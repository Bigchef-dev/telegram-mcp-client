import { describe, expect, it } from 'vitest';
import type { PendingClientTool } from '@shared/contracts/client-tools';
import type { OutboundDispatcher } from '@shared/ports/outbound-dispatcher';
import { ClientToolRegistry } from '../../src/tools/tools-registry';
import { OutboundGuardrails } from '../../src/outbound/guardrails';
import type { ClientToolDedupeStore } from '../../src/tools/client-tool-dedupe';
import type { ClientToolResult } from '@shared/contracts/run-trace';
import { FakeSender } from '../helpers';

const call = (overrides: Partial<PendingClientTool> = {}): PendingClientTool => ({
  toolCallId: 'call-1',
  name: 'telegram_send_poll',
  arguments: {
    question: 'Mobilisations ?',
    options: [{ text: 'Oui' }, { text: 'Non' }],
  },
  threadId: '1:2',
  agentId: 'agent-a',
  runId: 'run-1',
  sequence: 0,
  ...overrides,
});

const setup = () => {
  const sender = new FakeSender();
  const dispatched: unknown[] = [];
  const dispatcher: OutboundDispatcher = {
    async dispatch(instruction) {
      dispatched.push(instruction);
      return { status: 'sent', telegramMessageId: 42, pollId: 'poll-42' };
    },
  };
  let registry = new ClientToolRegistry({
    dispatcher,
    sender,
    getMessageId: () => 7,
  });
  return {
    sender,
    dispatcher,
    dispatched,
    get registry() {
      return registry;
    },
    set registry(value: ClientToolRegistry) {
      registry = value;
    },
  };
};

const turn = { traceId: 't1', threadId: '1:2', chatId: '1', agentId: 'agent-a' };

describe('ClientToolRegistry', () => {
  it('executes a poll once and returns the native ids', async () => {
    const deps = setup();
    const first = await deps.registry.execute(call(), turn);
    const second = await deps.registry.execute(call(), turn);
    expect(first).toMatchObject({ status: 'sent', telegramMessageId: 42, pollId: 'poll-42' });
    expect(second).toEqual(first);
    expect(deps.dispatched).toHaveLength(1);
  });

  it('rejects tools outside the client-executed catalogue', async () => {
    const deps = setup();
    const result = await deps.registry.execute(call({ name: 'telegram_confirm_action' }), turn);
    expect(result.status).toBe('rejected');
    expect(result.errorCode).toBe('unknown-client-tool');
    expect(deps.dispatched).toHaveLength(0);
  });

  it('rejects invalid arguments without dispatching', async () => {
    const deps = setup();
    const result = await deps.registry.execute(call({ arguments: { question: '' } }), turn);
    expect(result.status).toBe('rejected');
    expect(result.errorCode).toContain('invalid arguments');
    expect(deps.dispatched).toHaveLength(0);
  });

  it('dedupes across registry instances through the shared store', async () => {
    const stored = new Map<string, ClientToolResult>();
    const dedupe: ClientToolDedupeStore = {
      async get(id) {
        return stored.get(id) ?? null;
      },
      async set(id, result) {
        stored.set(id, result);
      },
    };
    const first = setup();
    const second = setup();
    const firstRegistry = new ClientToolRegistry({ ...first, getMessageId: () => 1, dedupe });
    const secondRegistry = new ClientToolRegistry({ ...second, getMessageId: () => 1, dedupe });
    await firstRegistry.execute(call(), turn);
    const replay = await secondRegistry.execute(call(), turn);
    expect(replay.status).toBe('sent');
    expect(first.dispatched).toHaveLength(1);
    expect(second.dispatched).toHaveLength(0);
  });

  it('enforces the per-turn send budget', async () => {
    const deps = setup();
    const registry = new ClientToolRegistry({
      dispatcher: deps.dispatcher,
      sender: deps.sender,
      getMessageId: () => 1,
      guardrails: new OutboundGuardrails({ threadId: '1:2', maxPerTurn: 0, paidMediaEnabled: false }),
    });
    const result = await registry.execute(call(), turn);
    expect(result.status).toBe('rejected');
    expect(result.errorCode).toMatch(/too many/i);
    expect(deps.dispatched).toHaveLength(0);
  });

  it('attaches a URL button to the current message', async () => {
    const deps = setup();
    const markups: Array<Record<string, unknown>> = [];
    deps.registry = new ClientToolRegistry({
      dispatcher: deps.dispatcher,
      sender: deps.sender,
      getMessageId: () => 7,
      onReplyMarkup: (markup) => markups.push(markup),
    });
    const result = await deps.registry.execute(
      call({
        toolCallId: 'call-url',
        name: 'telegram_attach_url_button',
        arguments: { label: 'Voir', url: 'https://example.com/event' },
      }),
      turn,
    );
    expect(result).toMatchObject({ status: 'attached', telegramMessageId: 7 });
    expect(deps.sender.replyMarkups).toHaveLength(1);
    expect(deps.sender.replyMarkups[0]?.replyMarkup).toEqual({
      inline_keyboard: [[{ text: 'Voir', url: 'https://example.com/event' }]],
    });
    expect(markups.at(-1)).toEqual({
      inline_keyboard: [[{ text: 'Voir', url: 'https://example.com/event' }]],
    });
  });
});
