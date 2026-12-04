import { Agent } from '@mastra/core';
import { mistral } from '@ai-sdk/mistral';
import type { Memory } from '@mastra/memory';
import { createTelegramOutboundTool } from '../tools/telegram-outbound.tool';

export const POLL_INSTRUCTION =
  'You are a Telegram assistant. Answer concisely and use the telegram_outbound tool to send native Telegram messages (polls, contacts, locations, venues, dice, media) when the user asks for them.';

export interface PollAgentDeps {
  memory: Memory;
  traceId: string;
  threadId: string;
  model?: string;
}

/** Mastra agent wired with the outbound Telegram tool. */
export const createPollAgent = (deps: PollAgentDeps): Agent =>
  new Agent({
    name: 'poll-telegram-assistant',
    description: 'Telegram assistant with per-conversation memory and native outbound messages',
    instructions: POLL_INSTRUCTION,
    memory: deps.memory,
    model: mistral(deps.model ?? 'mistral-small-latest'),
    tools: {
      telegram_outbound: createTelegramOutboundTool({
        traceId: deps.traceId,
        threadId: deps.threadId,
      }),
    },
  });
