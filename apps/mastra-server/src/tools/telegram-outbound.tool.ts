import { randomUUID } from 'node:crypto';
import { createTool } from '@mastra/core';
import { z } from 'zod';
import {
  OUTBOUND_KINDS,
  OutboundMessageInstructionSchema,
  type OutboundMessageInstruction,
} from '@shared/contracts/telegram-outbound';

const TelegramOutboundToolInputSchema = z.object({
  kind: z.enum(OUTBOUND_KINDS),
  /** Kind-specific payload, e.g. `{ "poll": {...} }` for a poll. */
  payload: z.record(z.unknown()).default({}),
});
export type TelegramOutboundToolInput = z.infer<typeof TelegramOutboundToolInputSchema>;

export interface OutboundTurnContext {
  traceId: string;
  threadId: string;
  /** Collects validated instructions so the AG-UI adapter can emit CUSTOM events. */
  onInstruction?: (instruction: OutboundMessageInstruction) => void;
}

/** Injects the turn identity and validates the model's outbound request. */
export const buildOutboundInstruction = (
  turn: OutboundTurnContext,
  input: TelegramOutboundToolInput,
): OutboundMessageInstruction => {
  const instruction = OutboundMessageInstructionSchema.parse({
    ...input.payload,
    kind: input.kind,
    instructionId: randomUUID(),
    traceId: turn.traceId,
    threadId: turn.threadId,
  });
  turn.onInstruction?.(instruction);
  return instruction;
};

/**
 * Mastra tool that lets the model request a native Telegram message. The result
 * is forwarded by the server's AG-UI adapter as a `telegram.outbound` CUSTOM
 * event; the gateway performs the actual send.
 */
export const createTelegramOutboundTool = (turn: OutboundTurnContext) =>
  createTool({
    id: 'telegram_outbound',
    description:
      'Send a native Telegram message (poll, contact, location, venue, dice, media, etc.) to the user.',
    inputSchema: TelegramOutboundToolInputSchema,
    execute: async ({ context }) => buildOutboundInstruction(turn, context),
  });
