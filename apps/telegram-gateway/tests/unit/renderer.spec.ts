import { describe, expect, it } from 'vitest';
import { MessageRenderer } from '../../src/egress/renderer';
import { FakeSender, type CapturedMessage } from '../helpers';
import type { Sender, SendExtra } from '../../src/egress/sender';

describe('MessageRenderer edit deduplication', () => {
  it('does not edit when the content is unchanged', async () => {
    const sender = new FakeSender();
    const renderer = new MessageRenderer({
      chatId: '1',
      agentName: 'Agent',
      sender,
      debounceMs: 5,
    });
    await renderer.start();
    await renderer.finalize();
    expect(sender.sent).toHaveLength(1);
    expect(sender.edits).toHaveLength(0);
  });

  it('skips a second flush with identical content', async () => {
    const sender = new FakeSender();
    const renderer = new MessageRenderer({
      chatId: '1',
      agentName: 'Agent',
      sender,
      debounceMs: 5,
    });
    await renderer.start();
    renderer.appendText('hello');
    await renderer.stop();
    const afterFirst = sender.edits.length;
    expect(afterFirst).toBeGreaterThan(0);
    await renderer.stop();
    expect(sender.edits.length).toBe(afterFirst);
  });

  it('ignores Telegram "message is not modified" errors', async () => {
    const sent: CapturedMessage[] = [];
    const sender: Sender = {
      async sendMessage(chatId, text, extra?: SendExtra) {
        sent.push({ chatId, text, extra });
        return { messageId: 1 };
      },
      async editMessageText() {
        throw new Error('Bad Request: message is not modified');
      },
      async sendJsonFile() {},
    };
    const renderer = new MessageRenderer({
      chatId: '1',
      agentName: 'Agent',
      sender,
      debounceMs: 5,
    });
    await renderer.start();
    renderer.appendText('hello');
    await expect(renderer.stop()).resolves.toBeUndefined();
    expect(sent).toHaveLength(1);
  });
});
