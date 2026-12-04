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


const TelegramPollToolInputSchema = z.object({
  question: z.string().min(1).max(300).describe('The poll question'),
  options: z
    .array(z.string().min(1).max(100))
    .min(2)
    .max(12)
    .describe('2 to 12 answer options'),
  type: z.enum(['regular', 'quiz']).optional().describe('regular poll or quiz'),
  isAnonymous: z.boolean().optional().describe('anonymous votes (default true)'),
  allowsMultipleAnswers: z.boolean().optional().describe('allow several answers'),
  correctOptionId: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe('0-based correct option (required for a quiz)'),
  explanation: z.string().max(200).optional().describe('quiz explanation'),
  openPeriod: z.number().int().min(5).max(600).optional().describe('auto-close after N seconds'),
  closeDate: z.number().int().nonnegative().optional().describe('unix close date (exclusive with openPeriod)'),
});
export type TelegramPollToolInput = z.infer<typeof TelegramPollToolInputSchema>;

/** Builds a validated native poll instruction. */
export const buildPollInstruction = (
  turn: OutboundTurnContext,
  input: TelegramPollToolInput,
): OutboundMessageInstruction => {
  const instruction = OutboundMessageInstructionSchema.parse({
    kind: 'poll',
    instructionId: randomUUID(),
    traceId: turn.traceId,
    threadId: turn.threadId,
    poll: input,
  });
  turn.onInstruction?.(instruction);
  return instruction;
};

/**
 * Dedicated poll tool. Exposing the concrete fields makes the model reliably
 * emit a NATIVE poll instead of listing options in a text message.
 */
export const createTelegramPollTool = (turn: OutboundTurnContext) =>
  createTool({
    id: 'telegram_send_poll',
    description:
      'Send a NATIVE Telegram poll or quiz (votable). Use this tool whenever the user asks for a poll, a sondage, a quiz or a vote. Never write poll options as a text message.',
    inputSchema: TelegramPollToolInputSchema,
    execute: async ({ context }) => buildPollInstruction(turn, context),
  });
