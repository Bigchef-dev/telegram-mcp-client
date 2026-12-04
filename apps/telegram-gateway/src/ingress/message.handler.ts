import { randomUUID } from 'node:crypto';
import type { AgentTargetResolver } from '@shared/ports/agent-target-resolver';
import type { CoreSessionStore } from '@shared/ports/core-session-store';
import type { TraceStore } from '@shared/ports/trace-store';
import type { OutboundDispatcher } from '@shared/ports/outbound-dispatcher';
import type { AgUiClient } from '../agui/client';
import type { AbortRegistry } from '../agui/abort-registry';
import type { AppConfig } from '../config/env';
import { MessageRenderer } from '../egress/renderer';
import type { Sender } from '../egress/sender';
import { OutboundGuardrails } from '../outbound/guardrails';
import { runTurn, type HitlPresenter } from './run-orchestrator';
import {
  routeInboundMessage,
  type InboundMessageInput,
  type MediaRouterDeps,
} from './media-router';
import { createLogger } from '@shared/logging/logger';
import { AccessDeniedError, AgentSelectionRequiredError } from '@shared/access/errors';

const logger = createLogger('message-handler');

export interface OutboundHandlerDeps {
  dispatcher: OutboundDispatcher;
  maxPerTurn: number;
  paidMediaEnabled: boolean;
}

export interface HandlerDeps {
  session: CoreSessionStore;
  traces: TraceStore;
  resolver: AgentTargetResolver;
  agui: AgUiClient;
  sender: Sender;
  aborts: AbortRegistry;
  config: AppConfig;
  outbound?: OutboundHandlerDeps;
  media?: MediaRouterDeps;
  hitl?: HitlPresenter;
}

export interface TextContext {
  chatId: string;
  userId: string;
  isText: boolean;
  text?: string;
  reply(text: string): Promise<void>;
}

export interface InboundContext {
  chatId: string;
  userId: string;
  input: InboundMessageInput;
  reply(text: string): Promise<void>;
}

export async function handleTextMessage(deps: HandlerDeps, ctx: TextContext): Promise<void> {
  if (!ctx.isText) return;
  const text = (ctx.text ?? '').trim();
  if (!text) return;

  const threadId = `${ctx.chatId}:${ctx.userId}`;
  const runId = randomUUID();
  const traceId = runId;

  let acquired: boolean;
  try {
    acquired = await deps.session.acquireLock(threadId, runId, deps.config.LOCK_TTL_MS);
  } catch {
    await ctx.reply('⚠️ State store unavailable. Please try again later.');
    return;
  }
  if (!acquired && !deps.aborts.has(threadId)) {
    // No local run owns this lock: it was left behind by a crash/restart.
    await deps.session.forceReleaseLock(threadId).catch(() => undefined);
    acquired = await deps.session
      .acquireLock(threadId, runId, deps.config.LOCK_TTL_MS)
      .catch(() => false);
  }
  if (!acquired) {
    await ctx.reply('⏳ A run is already in progress. Use /stop to cancel it.');
    return;
  }

  const controller = deps.aborts.register(threadId, deps.config.RUN_MAX_DURATION_MS);
  try {
    const agent = await deps.resolver.resolve({ threadId, userId: ctx.userId, signal: controller.signal });
    const renderer = new MessageRenderer({
      chatId: ctx.chatId,
      agentName: agent.agentName,
      sender: deps.sender,
      debounceMs: deps.config.DEBOUNCE_MS,
    });
    const guardrails = deps.outbound
      ? new OutboundGuardrails({
          threadId,
          maxPerTurn: deps.outbound.maxPerTurn,
          paidMediaEnabled: deps.outbound.paidMediaEnabled,
        })
      : undefined;
    logger.debug({ trace_id: traceId, thread_id: threadId, agent_id: agent.agentId }, 'run started');
    const status = await runTurn(
      {
        agui: deps.agui,
        session: deps.session,
        traces: deps.traces,
        historyDepth: deps.config.HISTORY_DEPTH,
        timezone: deps.config.TIMEZONE,
        ...(deps.hitl ? { hitl: deps.hitl } : {}),
        ...(deps.outbound && guardrails
          ? {
              outbound: {
                dispatcher: deps.outbound.dispatcher,
                guardrails,
                chatId: ctx.chatId,
              },
            }
          : {}),
      },
      {
        traceId,
        threadId,
        chatId: ctx.chatId,
        userId: ctx.userId,
        agentId: agent.agentId,
        agent,
        userText: text,
        renderer,
        signal: controller.signal,
      },
    );
    logger.debug({ trace_id: traceId, thread_id: threadId, status }, 'run finished');
  } catch (error) {
    if (error instanceof AccessDeniedError) {
      // One generic refusal: never reveal which agents or integrations exist.
      await ctx.reply('⛔ You are not allowed to use this assistant.');
    } else if (error instanceof AgentSelectionRequiredError) {
      const choices = error.choices.map((choice) => `• ${choice.agentId} — ${choice.agentName}`).join('\n');
      await ctx.reply(`Choose an agent with /agents <id>:\n${choices}`);
    } else {
      const message = error instanceof Error ? error.message : String(error);
      await ctx.reply(`⚠️ Run failed: ${message}`);
    }
  } finally {
    deps.aborts.release(threadId);
    await deps.session.releaseLock(threadId, runId).catch(() => undefined);
  }
}

/**
 * Routes any inbound Telegram message (text, voice, image via OCR, poll) to
 * text, then runs the agent. Unsupported or unreadable media gets a notice.
 */
export async function handleInboundMessage(
  deps: HandlerDeps,
  ctx: InboundContext,
): Promise<void> {
  if (!deps.media) {
    await handleTextMessage(deps, {
      chatId: ctx.chatId,
      userId: ctx.userId,
      isText: true,
      text: ctx.input.text,
      reply: ctx.reply,
    });
    return;
  }

  const routed = await routeInboundMessage(ctx.input, deps.media);
  if (routed.notice) {
    await ctx.reply(routed.notice);
    return;
  }
  await handleTextMessage(deps, {
    chatId: ctx.chatId,
    userId: ctx.userId,
    isText: true,
    text: routed.text,
    reply: ctx.reply,
  });
}
