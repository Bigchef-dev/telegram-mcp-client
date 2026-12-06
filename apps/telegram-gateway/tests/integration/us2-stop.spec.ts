import { afterEach, describe, expect, it } from 'vitest';
import { AbortRegistry } from '../../src/agui/abort-registry';
import { createAgUiClient } from '../../src/agui/client';
import { createStopCommand } from '../../src/commands/stop';
import { MessageRenderer } from '../../src/egress/renderer';
import { runTurn } from '../../src/ingress/run-orchestrator';
import { FakeSender, MemSessionStore, MemTraceStore } from '../helpers';
import { startMockSse, type MockSse } from '../contract/mock-sse-server';
import { enT } from '../helpers';

let mock: MockSse | undefined;
afterEach(async () => {
  await mock?.close();
  mock = undefined;
});

describe('US2 interruption', () => {
  it('reports a clean stop and aborts the controller', async () => {
    const aborts = new AbortRegistry();
    const controller = aborts.register('1:2', 5000);
    const replies: string[] = [];
    const cmd = createStopCommand({ aborts, session: new MemSessionStore() });
    await cmd({
      chatId: '1',
      userId: '2',
      args: [],
      locale: 'en',
      t: enT,
      reply: async (t) => {
        replies.push(t);
      },
      sendJsonFile: async () => undefined,
    });
    expect(replies[0]).toContain('stopped');
    expect(controller.signal.aborted).toBe(true);
  });

  it('reports when no run is in progress', async () => {
    const replies: string[] = [];
    const cmd = createStopCommand({ aborts: new AbortRegistry(), session: new MemSessionStore() });
    await cmd({
      chatId: '1',
      userId: '2',
      args: [],
      locale: 'en',
      t: enT,
      reply: async (t) => {
        replies.push(t);
      },
      sendJsonFile: async () => undefined,
    });
    expect(replies[0]).toContain('No run in progress');
  });

  it('auto-cancels a run after the max duration (timeout)', async () => {
    mock = await startMockSse({
      events: [{ type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: 'x' }],
      hang: true,
    });
    const aborts = new AbortRegistry();
    const controller = aborts.register('1:2', 20);
    const renderer = new MessageRenderer({
      chatId: '1',
      agentName: 'Agent A',
      sender: new FakeSender(),
      debounceMs: 5,
    });
    const status = await runTurn(
      { agui: createAgUiClient(), session: new MemSessionStore(), traces: new MemTraceStore(), historyDepth: 20 },
      {
        traceId: 't-timeout',
        threadId: '1:2',
        agentId: 'agent-a',
        agent: { agentId: 'agent-a', agentName: 'Agent A', endpoint: mock.url },
        userText: 'hi',
        renderer,
        signal: controller.signal,
      },
    );
    aborts.release('1:2');
    expect(status).toBe('timeout');
  });
});
