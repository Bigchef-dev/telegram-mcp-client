import { afterEach, describe, expect, it } from 'vitest';
import { AbortRegistry } from '../../src/agui/abort-registry';
import { createAgUiClient } from '../../src/agui/client';
import { StaticAgentTargetResolver } from '../../src/agui/static-agent-resolver';
import { createInspectCommand } from '../../src/commands/inspect';
import { createWhoamiCommand } from '../../src/commands/whoami';
import { handleTextMessage } from '../../src/ingress/message.handler';
import { FakeSender, MemSessionStore, MemTraceStore, testAgentTarget, testConfig } from '../helpers';
import { startMockSse, type MockSse } from '../contract/mock-sse-server';
import { enT } from '../helpers';

let mock: MockSse | undefined;
afterEach(async () => {
  await mock?.close();
  mock = undefined;
});

const runOnce = async (): Promise<{ traces: MemTraceStore; config: ReturnType<typeof testConfig> }> => {
  mock = await startMockSse({
    events: [
      { type: 'TOOL_CALL_START', toolCallId: 'c1', toolCallName: 'http', input: { authorization: 'Bearer zzzzz' } },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: 'answer' },
      { type: 'TOOL_CALL_END', toolCallId: 'c1', result: { ok: true } },
    ],
  });
  const config = testConfig(mock.url);
  const traces = new MemTraceStore();
  await handleTextMessage(
    {
      session: new MemSessionStore(),
      traces,
      resolver: new StaticAgentTargetResolver(testAgentTarget(config.AGUI_ENDPOINT)),
      agui: createAgUiClient(),
      sender: new FakeSender(),
      aborts: new AbortRegistry(),
      config,
    },
    { chatId: '1', userId: '2', isText: true, text: 'hi', reply: async () => undefined },
  );
  return { traces, config };
};

describe('US3 inspect + whoami', () => {
  it('returns the last trace as a secret-free JSON file', async () => {
    const { traces } = await runOnce();
    const documents: Array<{ filename: string; data: unknown }> = [];
    const cmd = createInspectCommand({ traces });
    await cmd({
      chatId: '1',
      userId: '2',
      args: [],
      locale: 'en',
      t: enT,
      reply: async () => undefined,
      sendJsonFile: async (filename, data) => {
        documents.push({ filename, data });
      },
    });
    expect(documents).toHaveLength(1);
    expect(documents[0]?.filename).toMatch(/^trace-.*\.json$/);
    expect(JSON.stringify(documents[0]?.data)).not.toContain('Bearer zzzzz');
  });

  it('reports unknown traces and empty state', async () => {
    const replies: string[] = [];
    const cmd = createInspectCommand({ traces: new MemTraceStore() });
    await cmd({
      chatId: '1',
      userId: '2',
      args: ['nope'],
      locale: 'en',
      t: enT,
      reply: async (t) => {
        replies.push(t);
      },
      sendJsonFile: async () => undefined,
    });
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
    expect(replies[0]).toContain('Trace not found or expired');
    expect(replies[1]).toContain('No trace available');
  });

  it('shows identity and last trace in /whoami', async () => {
    const { traces, config } = await runOnce();
    const replies: string[] = [];
    const cmd = createWhoamiCommand({
      resolver: new StaticAgentTargetResolver(testAgentTarget(config.AGUI_ENDPOINT)),
      traces,
      config,
      });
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
    expect(replies[0]).toContain('chat_id: 1');
    expect(replies[0]).toContain('agent-a');
    expect(replies[0]).toContain('last_trace:');
  });
});
