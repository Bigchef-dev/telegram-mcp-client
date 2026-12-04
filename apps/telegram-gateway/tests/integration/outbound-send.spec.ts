import { describe, expect, it } from 'vitest';
import type { AgUiClient } from '../../src/agui/client';
import { MessageRenderer } from '../../src/egress/renderer';
import { runTurn } from '../../src/ingress/run-orchestrator';
import { OutboundGuardrails } from '../../src/outbound/guardrails';
import type { OutboundDispatcher } from '@shared/ports/outbound-dispatcher';
import type { OutboundMessageInstruction } from '@shared/contracts/telegram-outbound';
import { TELEGRAM_OUTBOUND_EVENT } from '@shared/contracts/agui-events';
import { FakeSender, MemSessionStore, MemTraceStore } from '../helpers';

const instruction = (
  overrides: Partial<OutboundMessageInstruction> = {},
): OutboundMessageInstruction =>
  ({
    kind: 'poll',
    instructionId: 'i-1',
    traceId: 't1',
    threadId: '1:2',
    poll: { question: 'Q?', options: ['a', 'b'] },
    ...overrides,
  }) as OutboundMessageInstruction;

const aguiWith = (value: unknown): AgUiClient => ({
  async *stream() {
    yield { type: 'CUSTOM', name: TELEGRAM_OUTBOUND_EVENT, value } as never;
    yield { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: 'done' } as never;
  },
});

const setup = () => {
  const sender = new FakeSender();
  const session = new MemSessionStore();
  const traces = new MemTraceStore();
  const dispatched: OutboundMessageInstruction[] = [];
  const dispatcher: OutboundDispatcher = {
    async dispatch(i) {
      dispatched.push(i);
      return { status: 'sent', telegramMessageId: 99 };
    },
  };
  return { sender, session, traces, dispatcher, dispatched };
};

const run = (deps: ReturnType<typeof setup>, value: unknown) => {
  const renderer = new MessageRenderer({
    chatId: '1',
    agentName: 'Agent',
    sender: deps.sender,
    debounceMs: 5,
  });
  return runTurn(
    {
      agui: aguiWith(value),
      session: deps.session,
      traces: deps.traces,
      historyDepth: 20,
      outbound: {
        dispatcher: deps.dispatcher,
        guardrails: new OutboundGuardrails({
          threadId: '1:2',
          maxPerTurn: 5,
          paidMediaEnabled: false,
        }),
        chatId: '1',
      },
    },
    {
      traceId: 't1',
      threadId: '1:2',
      agentId: 'agent-a',
      agent: { agentId: 'agent-a', agentName: 'Agent', endpoint: 'http://x' },
      userText: 'make a poll',
      renderer,
      signal: new AbortController().signal,
    },
  );
};

describe('outbound native send via AG-UI', () => {
  it('dispatches a validated instruction and records it', async () => {
    const deps = setup();
    await run(deps, instruction());
    expect(deps.dispatched).toHaveLength(1);
    const trace = await deps.traces.get('t1');
    expect(trace?.outbound).toHaveLength(1);
    expect(trace?.outbound[0]).toMatchObject({ status: 'sent', telegramMessageId: 99, kind: 'poll' });
  });

  it('rejects a cross-conversation instruction without sending', async () => {
    const deps = setup();
    await run(deps, instruction({ threadId: '9:9' }));
    expect(deps.dispatched).toHaveLength(0);
    const trace = await deps.traces.get('t1');
    expect(trace?.outbound).toHaveLength(0);
  });

  it('ignores a malformed instruction', async () => {
    const deps = setup();
    await run(deps, { kind: 'poll', nope: true });
    expect(deps.dispatched).toHaveLength(0);
  });
});
