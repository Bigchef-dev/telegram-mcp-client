import { describe, expect, it } from 'vitest';
import { buildOutboundInstruction, buildPollInstruction } from '../../src/tools/telegram-outbound.tool';
import type { OutboundMessageInstruction } from '@shared/contracts/telegram-outbound';

describe('telegram outbound tool', () => {
  it('validates and collects the instruction for AG-UI emission', () => {
    const collected: OutboundMessageInstruction[] = [];
    const instruction = buildOutboundInstruction(
      {
        traceId: 't1',
        threadId: '1:2',
        onInstruction: (i) => collected.push(i),
      },
      { kind: 'poll', payload: { poll: { question: 'Q?', options: ['a', 'b'] } } },
    );
    expect(instruction.kind).toBe('poll');
    expect(instruction.threadId).toBe('1:2');
    expect(collected).toHaveLength(1);
    expect(collected[0]?.instructionId).toBe(instruction.instructionId);
  });

  it('builds a native poll instruction from the dedicated poll tool', () => {
    const collected: OutboundMessageInstruction[] = [];
    const instruction = buildPollInstruction(
      { traceId: 't1', threadId: '1:2', onInstruction: (i) => collected.push(i) },
      {
        question: 'Mobilisations ?',
        options: ['Oui', 'Non', 'Je ne sais pas'],
        type: 'regular',
        isAnonymous: false,
        allowsMultipleAnswers: false,
      },
    );
    expect(instruction.kind).toBe('poll');
    if (instruction.kind === 'poll') {
      expect(instruction.poll.question).toBe('Mobilisations ?');
      expect(instruction.poll.options).toHaveLength(3);
    }
    expect(collected).toHaveLength(1);
  });

  it('rejects a quiz without a correct option', () => {
    expect(() =>
      buildPollInstruction(
        { traceId: 't1', threadId: '1:2' },
        { question: 'Q?', options: ['a', 'b'], type: 'quiz' },
      ),
    ).toThrow();
  });

  it('rejects an invalid payload before it can be emitted', () => {
    const collected: OutboundMessageInstruction[] = [];
    expect(() =>
      buildOutboundInstruction(
        { traceId: 't1', threadId: '1:2', onInstruction: (i) => collected.push(i) },
        { kind: 'poll', payload: { poll: { question: 'Q?', options: ['only-one'] } } },
      ),
    ).toThrow();
    expect(collected).toHaveLength(0);
  });
});
