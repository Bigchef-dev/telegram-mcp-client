import { z } from 'zod';

/**
 * Permissive base for AG-UI stream events. Unknown fields are preserved so that
 * unsupported event types can be tolerated without breaking the stream.
 */
export const AgUiEventSchema = z.object({ type: z.string() }).passthrough();
export type AgUiEvent = z.infer<typeof AgUiEventSchema> & { [key: string]: unknown };

export interface ToolCallStartEvent extends AgUiEvent {
  type: 'TOOL_CALL_START';
  toolCallId: string;
  toolCallName: string;
}

export interface ToolCallArgsEvent extends AgUiEvent {
  type: 'TOOL_CALL_ARGS';
  toolCallId: string;
  delta: string;
}

export interface ToolCallEndEvent extends AgUiEvent {
  type: 'TOOL_CALL_END';
  toolCallId: string;
  result?: unknown;
}

export interface TextMessageContentEvent extends AgUiEvent {
  type: 'TEXT_MESSAGE_CONTENT';
  messageId: string;
  delta: string;
}

export interface StateDeltaEvent extends AgUiEvent {
  type: 'STATE_DELTA';
  delta: unknown;
}

export interface CustomEvent extends AgUiEvent {
  type: 'CUSTOM';
  name: string;
  value: unknown;
}

const str = (v: unknown): v is string => typeof v === 'string';

export const isActivity = (e: AgUiEvent): boolean => e.type.startsWith('ACTIVITY_');

export const isToolCallStart = (e: AgUiEvent): e is ToolCallStartEvent =>
  e.type === 'TOOL_CALL_START' && str(e.toolCallId) && str(e.toolCallName);

export const isToolCallArgs = (e: AgUiEvent): e is ToolCallArgsEvent =>
  e.type === 'TOOL_CALL_ARGS' && str(e.toolCallId) && str(e.delta);

export const isToolCallEnd = (e: AgUiEvent): e is ToolCallEndEvent =>
  e.type === 'TOOL_CALL_END' && str(e.toolCallId);

export const isTextMessageContent = (e: AgUiEvent): e is TextMessageContentEvent =>
  e.type === 'TEXT_MESSAGE_CONTENT' && str(e.delta);

export const isStateDelta = (e: AgUiEvent): e is StateDeltaEvent =>
  e.type === 'STATE_DELTA' && Array.isArray(e.delta);

export const isCustom = (e: AgUiEvent): e is CustomEvent =>
  e.type === 'CUSTOM' && str(e.name) && 'value' in e;

export const TELEGRAM_OUTBOUND_EVENT = 'telegram.outbound';
export const TELEGRAM_CLIENT_TOOL_EVENT = 'telegram.client-tool';

/** Human-validation suspension emitted while a tool call is blocked (Feature 004). */
export const TELEGRAM_HITL_EVENT = 'telegram.hitl';

export const isHitl = (e: AgUiEvent): e is CustomEvent =>
  isCustom(e) && e.name === TELEGRAM_HITL_EVENT;

export const isClientToolEvent = (e: AgUiEvent): e is CustomEvent =>
  isCustom(e) && e.name === TELEGRAM_CLIENT_TOOL_EVENT;

export const parseAgUiEvent = (raw: unknown): AgUiEvent => AgUiEventSchema.parse(raw);
