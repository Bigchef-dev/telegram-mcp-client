import { afterEach, describe, expect, it } from 'vitest';
import { createAgUiClient } from '../../src/agui/client';
import { MessageRenderer } from '../../src/egress/renderer';
import { runTurn } from '../../src/ingress/run-orchestrator';
import { FakeSender, MemSessionStore, MemTraceStore } from '../helpers';
import { startMockSse, type MockSse } from './mock-sse-server';

let mock: MockSse | undefined;
afterEach(async () => {
  await mock?.close();
  mock = undefined;
});

describe('streaming contract', () => {
  it('renders tool activity and streamed body, then persists a trace', async () => {
    mock = await startMockSse({
      events: [
        { type: 'ACTIVITY_DELTA', activityType: 'thinking' },
        { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'search' },
        { type: 'TOOL_CALL_END', toolCallId: 'c1', result: { ok: true } },
        { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: 'Hello ' },
        { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: 'world' },
        { type: 'STATE_DELTA', delta: [{ op: 'add', path: '/k', value: 1 }] },
      ],
    });
    const sender = new FakeSender();
    const session = new MemSessionStore();
    const traces = new MemTraceStore();
    const renderer = new MessageRenderer({ chatId: '1', agentName: 'Agent A', sender, debounceMs: 10 });
    const controller = new AbortController();

    const status = await runTurn(
      { agui: createAgUiClient(), session, traces, historyDepth: 20 },
      {
        traceId: 't1',
        threadId: '1:2',
        agentId: 'agent-a',
        agent: { agentId: 'agent-a', agentName: 'Agent A', endpoint: mock.url },
        userText: 'hi',
        renderer,
        signal: controller.signal,
      },
    );

    expect(status).toBe('success');
    const lastEdit = sender.edits.at(-1);
    expect(lastEdit?.text).toContain('Hello world');
    expect(lastEdit?.text).toContain('search');
    const saved = await traces.get('t1');
    expect(saved?.status).toBe('success');
    expect(saved?.events).toHaveLength(6);
    expect(await session.getState('1:2')).toEqual({ k: 1 });
  });
});
