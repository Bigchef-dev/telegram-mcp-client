import { describe, expect, it } from 'vitest';
import { createVerboseCommand } from '../../src/commands/verbose';
import { MemUserPreferenceStore } from '../helpers';
import { enT } from '../helpers';

describe('/verbose contract', () => {
  it('keeps callback data under 64 bytes in groups', async () => {
    const store = new MemUserPreferenceStore();
    const command = createVerboseCommand({ preferences: store });
    let markup: { inline_keyboard: Array<Array<{ callback_data: string }>> } | undefined;
    await command({
      chatId: '1',
      userId: '123456789012345',
      chatType: 'supergroup',
      args: ['on'],
      locale: 'en',
      t: enT,
      reply: async () => undefined,
      replyWithMarkup: async (_text, value) => {
        markup = value as typeof markup;
      },
      sendJsonFile: async () => undefined,
    });
    const data = markup?.inline_keyboard.flat().map((button) => button.callback_data) ?? [];
    expect(data.length).toBe(2);
    expect(data.every((value) => Buffer.byteLength(value, 'utf8') <= 64)).toBe(true);
  });
});
