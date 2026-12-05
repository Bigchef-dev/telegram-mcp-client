import { describe, expect, it } from 'vitest';
import {
  TELEGRAM_CLIENT_TOOL_EVENT,
  isClientToolEvent,
  type AgUiEvent,
} from '@shared/contracts/agui-events';
import { PendingClientToolSchema } from '@shared/contracts/client-tools';
import { MessageRenderer } from '../../src/egress/renderer';
import { runTurn } from '../../src/ingress/run-orchestrator';
import { FakeSender, MemSessionStore, MemTraceStore } from '../helpers';
import type { AgUiClient } from '../../src/agui/client';

const pending = {
  toolCallId: 'call-1',
  name: 'telegram_send_poll',
  arguments: { question: 'Q?', options: [{ text: 'a' }, { text: 'b' }] },
  threadId: '1:2',
  agentId: 'agent-a',
  runId: 'run-1',
  sequence: 0,
};

const client = (events: AgUiEvent[]): AgUiClient => ({
  async *stream() {
    for (const event of events) yield event;
  },
});

describe('client tool AG-UI contract', () => {
  it('recognises a telegram.client-tool CUSTOM event', () => {
    const event: AgUiEvent = {
      type: 'CUSTOM',
      name: TELEGRAM_CLIENT_TOOL_EVENT,
      value: pending,
    };
    expect(isClientToolEvent(event)).toBe(true);
    expect(PendingClientToolSchema.parse(pending)).toMatchObject({ toolCallId: 'call-1' });
  });

  it('reports pending tools and keeps the renderer open for the follow-up', async () => {
    const sender = new FakeSender();
    const renderer = new MessageRenderer({ chatId: '1', agentName: 'Agent', sender, debounceMs: 5 });
    let received: unknown[] = [];
    await runTurn(
      { agui: client([{ type: 'CUSTOM', name: TELEGRAM_CLIENT_TOOL_EVENT, value: pending }]), session: new MemSessionStore(), traces: new MemTraceStore(), historyDepth: 20 },
      {
        traceId: 't1',
        threadId: '1:2',
        agentId: 'agent-a',
        agent: { agentId: 'agent-a', agentName: 'Agent', endpoint: 'http://x' },
        userText: 'poll',
        deferFinalize: true,
        onPendingClientTools: (tools) => {
          received = tools;
        },
        renderer,
        signal: new AbortController().signal,
      },
    );
    expect(received).toHaveLength(1);
    expect(renderer.hasMessage()).toBe(true);
  });

  it('rejects the legacy telegram.outbound path without a native send', async () => {
    const sender = new FakeSender();
    const renderer = new MessageRenderer({ chatId: '1', agentName: 'Agent', sender, debounceMs: 5 });
    await runTurn(
      {
        agui: client([
          { type: 'CUSTOM', name: 'telegram.outbound', value: { kind: 'poll' } },
          { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: 'done' },
        ]),
        session: new MemSessionStore(),
        traces: new MemTraceStore(),
        historyDepth: 20,
      },
      {
        traceId: 't1',
        threadId: '1:2',
        agentId: 'agent-a',
        agent: { agentId: 'agent-a', agentName: 'Agent', endpoint: 'http://x' },
        userText: 'poll',
        renderer,
        signal: new AbortController().signal,
      },
    );
    expect(renderer.getBody()).toContain('no longer supported');
    expect(sender.sent).toHaveLength(1);
  });
});
