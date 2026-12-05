import { describe, expect, it } from 'vitest';
import type { Api } from 'grammy';
import { createGrammyOutboundSenders } from '../../src/outbound/grammy-senders';
import type { OutboundMessageInstruction } from '@shared/contracts/telegram-outbound';

const instruction = (): OutboundMessageInstruction => ({
  kind: 'poll',
  instructionId: 'i-1',
  traceId: 't1',
  threadId: '1:2',
  poll: {
    question: 'Q?',
    questionEntities: [{ type: 'custom_emoji', offset: 0, length: 1, customEmojiId: '9' }],
    options: [
      { text: 'Oui', textEntities: [{ type: 'custom_emoji', offset: 0, length: 3, customEmojiId: '8' }], media: { type: 'link', url: 'https://example.com' } },
      { text: 'Non', media: { type: 'photo', media: 'photo-id' } },
    ],
    type: 'quiz',
    isAnonymous: false,
    allowsMultipleAnswers: false,
    shuffleOptions: true,
    hideResultsUntilCloses: true,
    membersOnly: true,
    countryCodes: ['FR'],
    correctOptionIds: [0],
    explanation: 'Because',
    explanationMedia: { type: 'video', media: 'video-id' },
    description: 'Context',
    descriptionMedia: { type: 'photo', media: 'description-photo' },
    openPeriod: 60,
  },
});

describe('grammY poll sender', () => {
  it('maps the full poll payload and returns the native poll id', async () => {
    let captured: unknown[] = [];
    const api = {
      async sendPoll(...args: unknown[]) {
        captured = args;
        return { message_id: 77, poll: { id: 'poll-77' } };
      },
    } as unknown as Api;
    const senders = createGrammyOutboundSenders(api);
    const result = await senders.send(instruction(), '1');
    expect(result).toEqual({ messageId: 77, pollId: 'poll-77' });
    const [chatId, question, options, extra] = captured as [string, string, Array<Record<string, unknown>>, Record<string, unknown>];
    expect(chatId).toBe('1');
    expect(question).toBe('Q?');
    expect(options[0]).toMatchObject({
      text: 'Oui',
      text_entities: [{ type: 'custom_emoji', offset: 0, length: 3, custom_emoji_id: '8' }],
      media: { type: 'link', url: 'https://example.com' },
    });
    expect(extra).toMatchObject({
      type: 'quiz',
      is_anonymous: false,
      correct_option_ids: [0],
      explanation_media: { type: 'video', media: 'video-id' },
      media: { type: 'photo', media: 'description-photo' },
      country_codes: ['FR'],
      open_period: 60,
    });
  });
});
