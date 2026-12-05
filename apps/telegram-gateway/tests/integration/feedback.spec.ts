import { afterEach, describe, expect, it } from 'vitest';
import { AbortRegistry } from '../../src/agui/abort-registry';
import { createAgUiClient } from '../../src/agui/client';
import { StaticAgentTargetResolver } from '../../src/agui/static-agent-resolver';
import { handleInboundMessage, handleTextMessage } from '../../src/ingress/message.handler';
import { FakeSender, MemSessionStore, MemTraceStore, testAgentTarget, testConfig } from '../helpers';
import { startMockSse, type MockSse } from '../contract/mock-sse-server';

let mock: MockSse | undefined;
afterEach(async () => {
  await mock?.close();
  mock = undefined;
});

describe('message feedback', () => {
  it('acknowledges the source message and marks success', async () => {
    mock = await startMockSse({ events: [{ type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: 'ok' }] });
    const sender = new FakeSender();
    const traces = new MemTraceStore();
    const config = testConfig(mock.url);
    await handleTextMessage(
      {
        session: new MemSessionStore(),
        traces,
        resolver: new StaticAgentTargetResolver(testAgentTarget(config.AGUI_ENDPOINT)),
        agui: createAgUiClient(),
        sender,
        aborts: new AbortRegistry(),
        config,
      },
      { chatId: '1', userId: '2', isText: true, text: 'hello', messageId: 9, chatType: 'private', reply: async () => undefined },
    );
    expect(sender.reactions.map((entry) => entry.reactions)).toEqual([['👀'], ['✅']]);
    expect(sender.chatActions[0]).toEqual({ chatId: '1', action: 'typing' });
    const trace = traces.traces.get((await traces.getLast('1:2'))!.traceId);
    expect(trace?.reactions).toHaveLength(2);
    expect(trace?.chatActions.length).toBeGreaterThan(0);
  });

  it('marks errors on network failure', async () => {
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
      { chatId: '1', userId: '2', isText: true, text: 'hello', messageId: 9, chatType: 'private', reply: async () => undefined },
    );
    expect(sender.reactions.at(-1)?.reactions).toEqual(['❌']);
  });

  it('uses upload_photo while OCR runs', async () => {
    mock = await startMockSse({ events: [{ type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: 'ok' }] });
    const sender = new FakeSender();
    const config = testConfig(mock.url);
    await handleInboundMessage(
      {
        session: new MemSessionStore(),
        traces: new MemTraceStore(),
        resolver: new StaticAgentTargetResolver(testAgentTarget(config.AGUI_ENDPOINT)),
        agui: createAgUiClient(),
        sender,
        aborts: new AbortRegistry(),
        config,
        media: {
          ocr: { recognize: async () => ({ text: 'invoice', confidence: 1 }) },
          transcription: { transcribe: async () => ({ text: '' }) },
          minConfidence: 0.4,
        },
      },
      {
        chatId: '1',
        userId: '2',
        input: { type: 'photo', file: { data: new Uint8Array([1]) } },
        messageId: 9,
        chatType: 'private',
        reply: async () => undefined,
      },
    );
    expect(sender.chatActions[0]).toEqual({ chatId: '1', action: 'upload_photo' });
  });
});
