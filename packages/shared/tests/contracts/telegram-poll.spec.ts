import { describe, expect, it } from 'vitest';
import { PollPayloadSchema } from '../../src/contracts/telegram-outbound';

const base = {
  question: 'Mobilisations ?',
  options: [
    { text: 'Oui', media: { type: 'link', url: 'https://example.com/yes' } },
    { text: 'Non' },
  ],
};

describe('poll payload contract', () => {
  it('accepts media, links, entities and advanced flags', () => {
    const poll = PollPayloadSchema.parse({
      ...base,
      type: 'quiz',
      isAnonymous: false,
      allowsMultipleAnswers: true,
      allowsRevoting: false,
      shuffleOptions: true,
      hideResultsUntilCloses: true,
      membersOnly: true,
      countryCodes: ['FR', 'BE'],
      correctOptionIds: [0],
      questionEntities: [{ type: 'custom_emoji', offset: 0, length: 2, customEmojiId: '1' }],
      options: [
        {
          text: '✅ Oui',
          textEntities: [{ type: 'custom_emoji', offset: 0, length: 1, customEmojiId: '2' }],
          media: { type: 'photo', media: 'file-id' },
        },
        { text: 'Non', media: { type: 'link', url: 'https://example.com/no' } },
      ],
      explanation: 'Parce que.',
      explanationEntities: [{ type: 'bold', offset: 0, length: 6 }],
      explanationMedia: { type: 'video', media: 'file-id-2' },
      description: 'Contexte',
      descriptionMedia: { type: 'photo', media: 'file-id-3' },
      openPeriod: 60,
    });
    expect(poll.options[0]?.media?.type).toBe('photo');
    expect(poll.options[1]?.media?.type).toBe('link');
    expect(poll.correctOptionIds).toEqual([0]);
  });

  it('rejects mutually exclusive close settings', () => {
    expect(() => PollPayloadSchema.parse({ ...base, openPeriod: 60, closeDate: 1_700_000_000 })).toThrow();
  });

  it('requires a correct option for quizzes', () => {
    expect(() => PollPayloadSchema.parse({ ...base, type: 'quiz' })).toThrow();
  });

  it('requires exactly one correct option for single-answer quizzes', () => {
    expect(() =>
      PollPayloadSchema.parse({ ...base, type: 'quiz', correctOptionIds: [0, 1] }),
    ).toThrow();
  });

  it('rejects unsupported option media and description media', () => {
    expect(() =>
      PollPayloadSchema.parse({ ...base, options: [{ text: 'a', media: { type: 'audio', media: 'x' } }, { text: 'b' }] }),
    ).toThrow();
    expect(() =>
      PollPayloadSchema.parse({ ...base, descriptionMedia: { type: 'link', url: 'https://example.com' } }),
    ).toThrow();
  });

  it('rejects non custom-emoji entities and invalid flags', () => {
    expect(() =>
      PollPayloadSchema.parse({ ...base, questionEntities: [{ type: 'bold', offset: 0, length: 2 }] }),
    ).toThrow();
    expect(() => PollPayloadSchema.parse({ ...base, allowAddingOptions: true })).toThrow();
    expect(() => PollPayloadSchema.parse({ ...base, explanation: 'x' })).toThrow();
    expect(() =>
      PollPayloadSchema.parse({ ...base, type: 'quiz', correctOptionIds: [0], explanation: 'a\nb\nc\nd' }),
    ).toThrow();
    expect(() => PollPayloadSchema.parse({ ...base, countryCodes: ['fr'] })).toThrow();
  });
});
