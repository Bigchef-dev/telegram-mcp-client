import { z } from 'zod';

export const RunTraceStatusSchema = z.enum(['success', 'interrupted', 'timeout', 'error']);
export type RunTraceStatus = z.infer<typeof RunTraceStatusSchema>;

export const ToolCallStatusSchema = z.enum(['running', 'success', 'error']);
export type ToolCallStatus = z.infer<typeof ToolCallStatusSchema>;

export const ToolCallRecordSchema = z.object({
  toolCallId: z.string(),
  name: z.string(),
  input: z.unknown().optional(),
  output: z.unknown().optional(),
  status: ToolCallStatusSchema,
  startedAt: z.string().datetime(),
  endedAt: z.string().datetime().optional(),
});
export type ToolCallRecord = z.infer<typeof ToolCallRecordSchema>;

export const OutboundRecordStatusSchema = z.enum(['sent', 'rejected', 'failed', 'throttled']);
export type OutboundRecordStatus = z.infer<typeof OutboundRecordStatusSchema>;

export const OutboundRecordSchema = z.object({
  instructionId: z.string().min(1),
  kind: z.string().min(1),
  status: OutboundRecordStatusSchema,
  telegramMessageId: z.number().int().optional(),
  errorCode: z.string().optional(),
  sentAt: z.string().datetime().optional(),
  payload: z.unknown().optional(),
});
export type OutboundRecord = z.infer<typeof OutboundRecordSchema>;

export const TraceEventSchema = z
  .object({ type: z.string().min(1), seq: z.number().int().nonnegative() })
  .passthrough();
export type TraceEvent = z.infer<typeof TraceEventSchema>;

export const HitlDecisionOutcomeSchema = z.enum(['approve', 'deny', 'select', 'expired']);
export type HitlDecisionOutcome = z.infer<typeof HitlDecisionOutcomeSchema>;

export const HitlRecordSchema = z.object({
  suspensionId: z.string().min(1),
  kind: z.string().min(1),
  decision: HitlDecisionOutcomeSchema,
  decidedBy: z.string().optional(),
  decidedAt: z.string().datetime().optional(),
});
export type HitlRecord = z.infer<typeof HitlRecordSchema>;

export const A2aRecordSchema = z.object({
  peerId: z.string().min(1),
  taskId: z.string().optional(),
  state: z.string().min(1),
  startedAt: z.string().datetime(),
  endedAt: z.string().datetime().optional(),
  verifiedCard: z.boolean(),
});
export type A2aRecord = z.infer<typeof A2aRecordSchema>;

export const MaskingInfoSchema = z.object({
  applied: z.boolean(),
  fields: z.array(z.string()),
});

export const RunTraceSchema = z.object({
  traceId: z.string().min(1),
  threadId: z.string().regex(/^\d+:\d+$/),
  agentId: z.string().min(1),
  startedAt: z.string().datetime(),
  endedAt: z.string().datetime(),
  durationMs: z.number().min(0),
  status: RunTraceStatusSchema,
  events: z.array(TraceEventSchema),
  toolCalls: z.array(ToolCallRecordSchema),
  outbound: z.array(OutboundRecordSchema).default([]),
  hitl: z.array(HitlRecordSchema).default([]),
  a2a: z.array(A2aRecordSchema).default([]),
  stateSnapshot: z.unknown().nullable(),
  masking: MaskingInfoSchema,
});
export type RunTrace = z.infer<typeof RunTraceSchema>;
