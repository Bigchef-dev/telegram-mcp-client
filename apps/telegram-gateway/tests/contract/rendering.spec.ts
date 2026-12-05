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

const run = async (events: Array<Record<string, unknown>>) => {
  mock = await startMockSse({ events });
  const sender = new FakeSender();
  const renderer = new MessageRenderer({
    chatId: '1',
    agentName: 'Agent A',
    sender,
    debounceMs: 5,
  });
  const controller = new AbortController();
  const status = await runTurn(
    { agui: createAgUiClient(), session: new MemSessionStore(), traces: new MemTraceStore(), historyDepth: 20 },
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
  return { sender, renderer, status };
};

describe('two-pass rendering contract', () => {
  it('renders the final Markdown as Telegram-safe HTML without the cursor', async () => {
    const { sender } = await run([
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: '**bold** and [x](https://e.com)' },
    ]);
    const last = sender.edits.at(-1)?.text ?? '';
    expect(last).toContain('<b>bold</b>');
    expect(last).toContain('<a href="https://e.com">x</a>');
    expect(last).not.toContain('▍');
  });

  it('splits a long answer into ordered messages without exceeding 4 096 characters', async () => {
    const { sender } = await run([
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: `${'x'.repeat(4500)}\n\n${'y'.repeat(4500)}` },
    ]);
    expect(sender.sent.length).toBeGreaterThanOrEqual(2);
    for (const message of sender.sent) expect(message.text.length).toBeLessThanOrEqual(4096);
    for (const edit of sender.edits) expect(edit.text.length).toBeLessThanOrEqual(4096);
    const all = [...sender.sent.map((m) => m.text), ...sender.edits.map((e) => e.text)].join('');
    expect(all).toContain('x'.repeat(100));
    expect(all).toContain('y'.repeat(100));
  });
});
