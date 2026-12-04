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

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe('stop contract', () => {
  it('aborts an in-flight stream promptly and records interrupted', async () => {
    mock = await startMockSse({
      events: [{ type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: 'partial' }],
      hang: true,
    });
    const sender = new FakeSender();
    const traces = new MemTraceStore();
    const renderer = new MessageRenderer({ chatId: '1', agentName: 'Agent A', sender, debounceMs: 10 });
    const controller = new AbortController();

    const pending = runTurn(
      { agui: createAgUiClient(), session: new MemSessionStore(), traces, historyDepth: 20 },
      {
        traceId: 't2',
        threadId: '1:2',
        agentId: 'agent-a',
        agent: { agentId: 'agent-a', agentName: 'Agent A', endpoint: mock.url },
        userText: 'hi',
        renderer,
        signal: controller.signal,
      },
    );
    await sleep(60);
    controller.abort(new Error('user-stop'));
    const status = await pending;

    expect(status).toBe('interrupted');
    expect((await traces.get('t2'))?.status).toBe('interrupted');
  });
});
