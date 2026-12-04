import { describe, expect, it } from 'vitest';
import { HitlDecisionSchema, HitlSuspensionEventSchema } from '../../src/hitl/protocol';
import { HITL_TOOL_NAMES, isHitlToolName } from '../../src/hitl/catalog';

const event = {
  suspensionId: 'hitl_1',
  kind: 'confirm' as const,
  prompt: 'Delete the event?',
  threadId: '1:2',
  agentId: 'calendar',
  expiresAt: '2026-12-04T21:00:00.000Z',
};

describe('HITL protocol', () => {
  it('accepts a confirm event', () => {
    expect(HitlSuspensionEventSchema.safeParse(event).success).toBe(true);
  });

  it('requires options for select events and forbids them otherwise', () => {
    expect(
      HitlSuspensionEventSchema.safeParse({ ...event, kind: 'select', options: ['a'] }).success,
    ).toBe(false);
    expect(
      HitlSuspensionEventSchema.safeParse({ ...event, kind: 'confirm', options: ['a', 'b'] }).success,
    ).toBe(false);
    expect(
      HitlSuspensionEventSchema.safeParse({ ...event, kind: 'select', options: ['a', 'b'] }).success,
    ).toBe(true);
  });

  it('bounds the prompt and the option count', () => {
    expect(HitlSuspensionEventSchema.safeParse({ ...event, prompt: 'x'.repeat(3001) }).success).toBe(
      false,
    );
    expect(
      HitlSuspensionEventSchema.safeParse({
        ...event,
        kind: 'select',
        options: Array.from({ length: 11 }, (_, index) => `o${index}`),
      }).success,
    ).toBe(false);
  });

  it('requires a value for a select decision', () => {
    expect(HitlDecisionSchema.safeParse({ suspensionId: 's', decision: 'select' }).success).toBe(false);
    expect(
      HitlDecisionSchema.safeParse({ suspensionId: 's', decision: 'select', value: 'a' }).success,
    ).toBe(true);
  });

  it('exposes a closed interaction-tool catalogue', () => {
    expect(HITL_TOOL_NAMES).toEqual(['telegram_confirm_action', 'telegram_select_option']);
    expect(isHitlToolName('telegram_confirm_action')).toBe(true);
    expect(isHitlToolName('telegram_delete_everything')).toBe(false);
  });
});
