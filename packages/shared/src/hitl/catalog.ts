/**
 * Closed catalogue of front-end interaction tools an agent may request.
 * These are an operator-authorised UX capability, never a security control:
 * approval enforcement lives in `requireApprovalTools` (FR-036).
 */
export const HITL_TOOL_NAMES = ['telegram_confirm_action', 'telegram_select_option'] as const;

export type HitlToolName = (typeof HITL_TOOL_NAMES)[number];

export const isHitlToolName = (value: string): value is HitlToolName =>
  (HITL_TOOL_NAMES as readonly string[]).includes(value);
