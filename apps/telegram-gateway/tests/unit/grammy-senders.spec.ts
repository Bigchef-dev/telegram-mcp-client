import { describe, expect, it } from 'vitest';
import type { Api } from 'grammy';
import { createGrammyOutboundSenders } from '../../src/outbound/grammy-senders';
import type { OutboundMessageInstruction } from '@shared/contracts/telegram-outbound';

interface Call {
  method: string;
  args: unknown[];
}

const fakeApi = (calls: Call[]): Api => {
  const record =
    (method: string) =>
    (...args: unknown[]) => {
      calls.push({ method, args });
      if (method === 'sendMediaGroup') {
        return Promise.resolve([{ message_id: calls.length }]);
      }
      return Promise.resolve({ message_id: calls.length });
    };
  const methods = [
    'sendMessage',
    'sendPhoto',
    'sendDocument',
    'sendVideo',
    'sendAudio',
    'sendVoice',
    'sendAnimation',
    'sendVideoNote',
    'sendSticker',
    'sendMediaGroup',
    'sendLocation',
    'sendVenue',
    'sendContact',
    'sendPoll',
    'sendDice',
    'sendPaidMedia',
  ];
  const api: Record<string, unknown> = {};
  for (const m of methods) api[m] = record(m);
  return api as unknown as Api;
};

const base = { instructionId: 'i', traceId: 't', threadId: '1:2' };
const media = { source: 'file_id' as const, value: 'abc', kind: 'photo' as const };

describe('grammY outbound senders', () => {
  const cases: Array<[OutboundMessageInstruction, string]> = [
    [{ ...base, kind: 'text', text: 'hi' } as OutboundMessageInstruction, 'sendMessage'],
    [{ ...base, kind: 'photo', media } as OutboundMessageInstruction, 'sendPhoto'],
    [{ ...base, kind: 'document', media: { ...media, kind: 'document' } } as OutboundMessageInstruction, 'sendDocument'],
    [{ ...base, kind: 'location', latitude: 1, longitude: 2 } as OutboundMessageInstruction, 'sendLocation'],
    [{ ...base, kind: 'venue', latitude: 1, longitude: 2, title: 'T', address: 'A' } as OutboundMessageInstruction, 'sendVenue'],
    [{ ...base, kind: 'contact', phoneNumber: '+33123456789', firstName: 'J' } as OutboundMessageInstruction, 'sendContact'],
    [{ ...base, kind: 'poll', poll: { question: 'Q', options: [{ text: 'a' }, { text: 'b' }], type: 'regular', isAnonymous: true, allowsMultipleAnswers: false } } as OutboundMessageInstruction, 'sendPoll'],
    [{ ...base, kind: 'dice', emoji: '🎲' } as OutboundMessageInstruction, 'sendDice'],
    [{ ...base, kind: 'media_group', items: [media, media] } as OutboundMessageInstruction, 'sendMediaGroup'],
  ];

  for (const [instruction, expected] of cases) {
    it(`maps ${instruction.kind} to ${expected}`, async () => {
      const calls: Call[] = [];
      const senders = createGrammyOutboundSenders(fakeApi(calls));
      const result = await senders.send(instruction, '1');
      expect(calls.map((c) => c.method)).toContain(expected);
      expect(result.messageId).toBeGreaterThan(0);
    });
  }
});
