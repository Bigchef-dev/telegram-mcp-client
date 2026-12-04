import { describe, expect, it } from 'vitest';
import {
  isCustom,
  TELEGRAM_OUTBOUND_EVENT,
  type AgUiEvent,
} from '@shared/contracts/agui-events';
import { parseOutboundInstruction } from '@shared/contracts/telegram-outbound';

describe('telegram.outbound AG-UI custom event', () => {
  it('recognises a CUSTOM event and validates the instruction', () => {
    const event: AgUiEvent = {
      type: 'CUSTOM',
      name: TELEGRAM_OUTBOUND_EVENT,
      value: {
        kind: 'poll',
        instructionId: 'i',
        traceId: 't',
        threadId: '1:2',
        poll: { question: 'Q?', options: ['a', 'b'] },
      },
    };
    expect(isCustom(event)).toBe(true);
    if (!isCustom(event)) throw new Error('not custom');
    expect(event.name).toBe(TELEGRAM_OUTBOUND_EVENT);
    const instruction = parseOutboundInstruction(event.value);
    expect(instruction.kind).toBe('poll');
  });

  it('rejects a malformed instruction', () => {
    expect(() => parseOutboundInstruction({ kind: 'poll' })).toThrow();
  });
});
