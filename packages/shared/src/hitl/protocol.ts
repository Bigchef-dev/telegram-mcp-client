import { z } from 'zod';

export const HITL_SUSPENSION_KINDS = ['confirm', 'select', 'a2a-input'] as const;
export const HitlSuspensionKindSchema = z.enum(HITL_SUSPENSION_KINDS);
export type HitlSuspensionKind = z.infer<typeof HitlSuspensionKindSchema>;

export const HitlContextEntrySchema = z
  .object({
    label: z.string().min(1).max(40),
    value: z.string().min(1).max(200),
  })
  .strict();
export type HitlContextEntry = z.infer<typeof HitlContextEntrySchema>;

export const HitlSuspensionEventSchema = z
  .object({
    suspensionId: z.string().min(1),
    kind: HitlSuspensionKindSchema,
    prompt: z.string().min(1).max(3000),
    summary: z.string().min(1).max(200).optional(),
    context: z.array(HitlContextEntrySchema).max(6).optional(),
    options: z.array(z.string().min(1)).min(2).max(10).optional(),
    threadId: z.string().min(1),
    agentId: z.string().min(1),
    expiresAt: z.string().datetime(),
  })
  .strict()
  .superRefine((event, ctx) => {
    if (event.kind === 'select' && !event.options) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['options'],
        message: 'required when kind is "select"',
      });
    }
    if (event.kind !== 'select' && event.options) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['options'],
        message: 'only allowed when kind is "select"',
      });
    }
  });
export type HitlSuspensionEvent = z.infer<typeof HitlSuspensionEventSchema>;

export const HITL_DECISIONS = ['approve', 'deny', 'select'] as const;
export const HitlDecisionSchema = z
  .object({
    suspensionId: z.string().min(1),
    decision: z.enum(HITL_DECISIONS),
    value: z.string().min(1).max(2000).optional(),
  })
  .strict()
  .superRefine((payload, ctx) => {
    if (payload.decision === 'select' && payload.value === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['value'],
        message: 'required when decision is "select"',
      });
    }
  });
export type HitlDecision = z.infer<typeof HitlDecisionSchema>;

export class HitlDeniedError extends Error {
  constructor(
    readonly suspensionId: string,
    message = 'Human validation was declined or expired',
  ) {
    super(message);
    this.name = 'HitlDeniedError';
  }
}
