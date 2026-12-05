import { describe, expect, it } from 'vitest';
import {
  OutboundMessageInstructionSchema,
  PollPayloadSchema,
  OUTBOUND_KINDS,
} from '../../src/contracts/telegram-outbound';

const base = { instructionId: 'i-1', traceId: 't-1', threadId: '1:2' };
const media = { source: 'file_id' as const, value: 'abc', kind: 'photo' as const };

const validByKind = (kind: string) => {
  switch (kind) {
    case 'text':
      return { ...base, kind, text: 'hello' };
    case 'media_group':
      return { ...base, kind, items: [media, media] };
    case 'location':
      return { ...base, kind, latitude: 48.8, longitude: 2.3 };
    case 'venue':
      return { ...base, kind, latitude: 48.8, longitude: 2.3, title: 'T', address: 'A' };
    case 'contact':
      return { ...base, kind, phoneNumber: '+33123456789', firstName: 'Jane' };
    case 'poll':
      return { ...base, kind, poll: { question: 'Q?', options: [{ text: 'a' }, { text: 'b' }] } };
    case 'dice':
      return { ...base, kind, emoji: '🎲' };
    case 'paid_media':
      return { ...base, kind, stars: 1, media: [media] };
    default:
      return { ...base, kind, media };
  }
};

describe('OutboundMessageInstructionSchema', () => {
  it('accepts every advertised kind', () => {
    for (const kind of OUTBOUND_KINDS) {
      expect(() => OutboundMessageInstructionSchema.parse(validByKind(kind))).not.toThrow();
    }
    expect(OUTBOUND_KINDS).toHaveLength(16);
  });

  it('rejects a poll with no options', () => {
    const result = PollPayloadSchema.safeParse({ question: 'Q?', options: [] });
    expect(result.success).toBe(false);
  });

  it('requires correctOptionIds for a quiz', () => {
    const result = PollPayloadSchema.safeParse({
      question: 'Q?',
      options: [{ text: 'a' }, { text: 'b' }],
      type: 'quiz',
    });
    expect(result.success).toBe(false);
  });

  it('rejects openPeriod together with closeDate', () => {
    const result = PollPayloadSchema.safeParse({
      question: 'Q?',
      options: [{ text: 'a' }, { text: 'b' }],
      openPeriod: 30,
      closeDate: 1_900_000_000,
    });
    expect(result.success).toBe(false);
  });

  it('rejects a media_group with a single item', () => {
    const result = OutboundMessageInstructionSchema.safeParse({
      ...base,
      kind: 'media_group',
      items: [media],
    });
    expect(result.success).toBe(false);
  });

  it('rejects a threadId that is not chatId:userId', () => {
    const result = OutboundMessageInstructionSchema.safeParse({
      instructionId: 'i',
      traceId: 't',
      threadId: 'not-a-thread',
      kind: 'text',
      text: 'x',
    });
    expect(result.success).toBe(false);
  });

  it('accepts a quiz with a valid correctOptionIds list', () => {
    const result = PollPayloadSchema.safeParse({
      question: 'Q?',
      options: [{ text: 'a' }, { text: 'b' }],
      type: 'quiz',
      correctOptionIds: [1],
      explanation: 'because',
    });
    expect(result.success).toBe(true);
  });
});
