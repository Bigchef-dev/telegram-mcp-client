import { describe, expect, it } from 'vitest';
import { OutboundGuardrails } from '../../src/outbound/guardrails';
import type { OutboundMessageInstruction } from '@shared/contracts/telegram-outbound';

const text = (overrides: Partial<OutboundMessageInstruction> = {}): OutboundMessageInstruction =>
  ({
    kind: 'text',
    instructionId: 'i-1',
    traceId: 't-1',
    threadId: '1:2',
    text: 'hi',
    ...overrides,
  }) as OutboundMessageInstruction;

describe('OutboundGuardrails', () => {
  it('rejects a send to a foreign conversation', () => {
    const g = new OutboundGuardrails({ threadId: '1:2', maxPerTurn: 5, paidMediaEnabled: false });
    expect(g.check(text({ threadId: '9:9' }))).toMatchObject({ ok: false });
  });

  it('ignores duplicate instructions', () => {
    const g = new OutboundGuardrails({ threadId: '1:2', maxPerTurn: 5, paidMediaEnabled: false });
    expect(g.check(text())).toEqual({ ok: true });
    g.markAccepted('i-1');
    expect(g.check(text())).toMatchObject({ ok: false, ignored: true });
  });

  it('enforces the per-turn budget', () => {
    const g = new OutboundGuardrails({ threadId: '1:2', maxPerTurn: 1, paidMediaEnabled: false });
    g.markAccepted('a');
    expect(g.check(text({ instructionId: 'b' }))).toMatchObject({ ok: false });
  });

  it('allows a poll with description media', () => {
    const g = new OutboundGuardrails({ threadId: '1:2', maxPerTurn: 5, paidMediaEnabled: false });
    const poll = {
      kind: 'poll',
      instructionId: 'pm',
      traceId: 't',
      threadId: '1:2',
      poll: {
        question: 'Q?',
        options: [{ text: 'a' }, { text: 'b' }],
        type: 'regular',
        isAnonymous: true,
        allowsMultipleAnswers: false,
        descriptionMedia: { type: 'photo', media: 'https://example.com/a.jpg' },
      },
    } as OutboundMessageInstruction;
    expect(g.check(poll)).toMatchObject({ ok: true });
  });

  it('gates paid media behind the flag', () => {
    const g = new OutboundGuardrails({ threadId: '1:2', maxPerTurn: 5, paidMediaEnabled: false });
    const paid = {
      kind: 'paid_media',
      instructionId: 'p',
      traceId: 't',
      threadId: '1:2',
      stars: 1,
      media: [{ source: 'file_id', value: 'x', kind: 'photo' }],
    } as OutboundMessageInstruction;
    expect(g.check(paid)).toMatchObject({ ok: false });
  });
});
