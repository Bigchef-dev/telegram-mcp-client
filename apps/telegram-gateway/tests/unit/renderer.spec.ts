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

describe('MessageRenderer inline keyboard', () => {
  const keyboard = { inline_keyboard: [[{ text: 'Voir', url: 'https://example.com' }]] };

  it('keeps the reply markup on every streaming edit and the final render', async () => {
    const sender = new FakeSender();
    const renderer = new MessageRenderer({ chatId: '1', agentName: 'Agent', sender, debounceMs: 5 });
    renderer.setReplyMarkup(keyboard);
    await renderer.start();
    expect(sender.sent[0]?.extra?.reply_markup).toEqual(keyboard);

    renderer.appendText('first');
    await renderer.stop();
    expect(sender.edits.at(-1)?.extra?.reply_markup).toEqual(keyboard);

    renderer.appendText(' second');
    await renderer.finalize();
    expect(sender.edits.at(-1)?.extra?.reply_markup).toEqual(keyboard);
  });

  it('omits the markup when none is attached', async () => {
    const sender = new FakeSender();
    const renderer = new MessageRenderer({ chatId: '1', agentName: 'Agent', sender, debounceMs: 5 });
    await renderer.start();
    renderer.appendText('hello');
    await renderer.stop();
    expect(sender.sent[0]?.extra).not.toHaveProperty('reply_markup');
    expect(sender.edits.at(-1)?.extra).not.toHaveProperty('reply_markup');
  });

  it('restores the keyboard when the message is recreated after deletion', async () => {
    const sender = new FakeSender();
    const renderer = new MessageRenderer({ chatId: '1', agentName: 'Agent', sender, debounceMs: 5 });
    renderer.setReplyMarkup(keyboard);
    await renderer.start();
    await renderer.finalize();
    expect(sender.sent.at(-1)?.extra?.reply_markup).toEqual(keyboard);
  });
});
