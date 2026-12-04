import { afterEach, describe, expect, it } from 'vitest';
import { AbortRegistry } from '../../src/agui/abort-registry';
import { createAgUiClient } from '../../src/agui/client';
import { StaticAgentTargetResolver } from '../../src/agui/static-agent-resolver';
import { handleTextMessage } from '../../src/ingress/message.handler';
import { FakeSender, MemSessionStore, MemTraceStore, testAgentTarget, testConfig } from '../helpers';
import { startMockSse, type MockSse } from '../contract/mock-sse-server';

let mock: MockSse | undefined;
afterEach(async () => {
  await mock?.close();
  mock = undefined;
});

describe('US1 streaming conversation', () => {
  it('drives a full turn from a text message and persists a trace', async () => {
    mock = await startMockSse({
      events: [
        { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'search' },
        { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: 'Hi there' },
        { type: 'TOOL_CALL_END', toolCallId: 'c1', result: { ok: true } },
      ],
    });
    const sender = new FakeSender();
    const session = new MemSessionStore();
    const traces = new MemTraceStore();
    const config = testConfig(mock.url);

    await handleTextMessage(
      {
        session,
        traces,
        resolver: new StaticAgentTargetResolver(testAgentTarget(config.AGUI_ENDPOINT)),
        agui: createAgUiClient(),
        sender,
        aborts: new AbortRegistry(),
        config,
      },
      { chatId: '1', userId: '2', isText: true, text: 'hello', reply: async () => undefined },
    );

    expect(sender.sent.length + sender.edits.length).toBeGreaterThan(0);
    const trace = await traces.getLast('1:2');
    expect(trace).not.toBeNull();
    expect(trace?.agentId).toBe('agent-a');
  });

  it('ignores non-text messages', async () => {
    const sender = new FakeSender();
    const config = testConfig('http://127.0.0.1:1/run');
    await handleTextMessage(
      {
        session: new MemSessionStore(),
        traces: new MemTraceStore(),
        resolver: new StaticAgentTargetResolver(testAgentTarget(config.AGUI_ENDPOINT)),
        agui: createAgUiClient(),
        sender,
        aborts: new AbortRegistry(),
        config,
      },
      { chatId: '1', userId: '2', isText: false, reply: async () => undefined },
    );
    expect(sender.sent).toHaveLength(0);
  });
});
