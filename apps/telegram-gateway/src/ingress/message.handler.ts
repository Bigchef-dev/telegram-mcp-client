import { randomUUID } from 'node:crypto';
import type { AgentTargetResolver } from '@shared/ports/agent-target-resolver';
import type { CoreSessionStore, SessionMessage } from '@shared/ports/core-session-store';
import type { PendingClientTool } from '@shared/contracts/client-tools';
import type { ChatActionRecord, ClientToolResult, ReactionRecord } from '@shared/contracts/run-trace';
import type { TelegramChatAction } from '../egress/sender';
import type { UserPreferenceStore } from '@shared/ports/user-preference-store';
import { MessageFeedback } from './feedback';
import { ClientToolRegistry } from '../tools/tools-registry';
import type { ClientToolDedupeStore } from '../tools/client-tool-dedupe';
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
import { getDefaultTranslator, type TranslateFn } from '../i18n';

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
  preferences?: UserPreferenceStore;
  clientToolDedupe?: ClientToolDedupeStore;
}

export interface TextContext {
  chatId: string;
  userId: string;
  isText: boolean;
  text?: string;
  messageId?: number;
  chatType?: 'private' | 'group' | 'supergroup' | 'channel';
  chatAction?: TelegramChatAction;
  /** Locale resolved for the message sender (defaults to English). */
  locale?: string;
  /** Translator bound to `locale` (defaults to the English catalogue). */
  t?: TranslateFn;
  reply(text: string): Promise<void>;
}

export interface InboundContext {
  chatId: string;
  userId: string;
  input: InboundMessageInput;
  messageId?: number;
  chatType?: 'private' | 'group' | 'supergroup' | 'channel';
  chatAction?: TelegramChatAction;
  /** Locale resolved for the message sender (defaults to English). */
  locale?: string;
  /** Translator bound to `locale` (defaults to the English catalogue). */
  t?: TranslateFn;
  reply(text: string): Promise<void>;
}

export async function handleTextMessage(deps: HandlerDeps, ctx: TextContext): Promise<void> {
  const t = ctx.t ?? getDefaultTranslator();
  const locale = ctx.locale ?? 'en';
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
    await ctx.reply(t('run-state-unavailable'));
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
    await ctx.reply(t('run-in-progress'));
    return;
  }

  const controller = deps.aborts.register(threadId, deps.config.RUN_MAX_DURATION_MS);
  let feedback: MessageFeedback | undefined;
  try {
    const agent = await deps.resolver.resolve({ threadId, userId: ctx.userId, signal: controller.signal });
    const verbose = (await deps.preferences?.getVerbose(ctx.userId).catch(() => false)) ?? false;
    const renderer = new MessageRenderer({
      chatId: ctx.chatId,
      agentName: agent.agentName,
      sender: deps.sender,
      debounceMs: deps.config.DEBOUNCE_MS,
      ...(ctx.messageId !== undefined ? { sourceMessageId: ctx.messageId } : {}),
      ...(ctx.chatType ? { chatType: ctx.chatType } : {}),
      verbose,
      translate: t,
    });
    const guardrails = deps.outbound
      ? new OutboundGuardrails({
          threadId,
          maxPerTurn: deps.outbound.maxPerTurn,
          paidMediaEnabled: deps.outbound.paidMediaEnabled,
        })
      : undefined;
    logger.debug({ trace_id: traceId, thread_id: threadId, agent_id: agent.agentId }, 'run started');
    const registry = deps.outbound
      ? new ClientToolRegistry({
          dispatcher: deps.outbound.dispatcher,
          sender: deps.sender,
          getMessageId: () => renderer.getMessageId(),
          ...(deps.clientToolDedupe ? { dedupe: deps.clientToolDedupe } : {}),
          ...(guardrails ? { guardrails } : {}),
          onReplyMarkup: (markup) => renderer.setReplyMarkup(markup),
        })
      : undefined;
    const orchestratorDeps = {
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
    };

    let status = 'success' as Awaited<ReturnType<typeof runTurn>>;
    const clientToolResults: ClientToolResult[] = [];
    const reactionRecords: ReactionRecord[] = [];
    const chatActionRecords: ChatActionRecord[] = [];
    feedback = new MessageFeedback({
      sender: deps.sender,
      chatId: ctx.chatId,
      ...(ctx.chatType ? { chatType: ctx.chatType } : {}),
      ...(ctx.messageId !== undefined ? { messageId: ctx.messageId } : {}),
      ...(ctx.chatAction ? { action: ctx.chatAction } : {}),
      reactions: reactionRecords,
      chatActions: chatActionRecords,
    });
    await feedback.received();
    let transcript: SessionMessage[] | undefined;
    let pending: PendingClientTool[] = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      pending = [];
      status = await runTurn(orchestratorDeps, {
        traceId,
        threadId,
        chatId: ctx.chatId,
        userId: ctx.userId,
        locale,
        t,
        agentId: agent.agentId,
        agent,
        userText: text,
        ...(transcript ? { messages: transcript } : {}),
        deferFinalize: true,
        onPendingClientTools: (tools) => {
          pending = [...tools];
        },
        clientToolResults,
        reactionRecords,
        chatActionRecords,
        renderer,
        signal: controller.signal,
      });
      if (pending.length === 0) break;
      if (!registry) {
        renderer.setHeaderState('error');
        renderer.appendText(`\n\n${t('run-client-tools-unavailable')}`);
        status = 'error';
        break;
      }
      const results = [];
      for (const call of pending) {
        const result = await registry.execute(call, {
          traceId,
          threadId,
          chatId: ctx.chatId,
          agentId: agent.agentId,
        });
        results.push(result);
        clientToolResults.push(result);
        renderer.addActivity({
          stepId: call.toolCallId,
          label: call.name,
          status: result.status === 'sent' || result.status === 'attached' ? 'done' : 'error',
        });
      }
      const history = await deps.session.getHistory(threadId, deps.config.HISTORY_DEPTH + 20);
      const now = new Date().toISOString();
      const assistant: SessionMessage = {
        id: `assistant-tool-${attempt}-${Date.now()}`,
        role: 'assistant',
        content: '',
        timestamp: now,
        toolCalls: pending.map((call) => ({
          id: call.toolCallId,
          name: call.name,
          args: call.arguments,
        })),
      };
      const toolMessages: SessionMessage[] = results.map((result) => ({
        id: `tool-${result.toolCallId}`,
        role: 'tool',
        content: JSON.stringify(result),
        timestamp: now,
        toolCallId: result.toolCallId,
        toolName: result.name,
        ...(result.errorCode ? { error: result.errorCode } : {}),
      }));
      await deps.session.appendMessages(threadId, [assistant, ...toolMessages]);
      transcript = [...history, assistant, ...toolMessages];
    }
    await feedback.terminal(status);
    const savedTrace = await deps.traces.get(traceId).catch(() => null);
    if (savedTrace) {
      await deps.traces
        .save({ ...savedTrace, reactions: reactionRecords, chatActions: chatActionRecords })
        .catch(() => undefined);
    }
    await renderer.finalize();
    const answer = renderer.getBody();
    if (answer) {
      await deps.session.appendMessages(threadId, [
        { id: `assistant-${Date.now()}`, role: 'assistant', content: answer, timestamp: new Date().toISOString() },
      ]);
    }
    logger.debug({ trace_id: traceId, thread_id: threadId, status }, 'run finished');
  } catch (error) {
    if (error instanceof AccessDeniedError) {
      // One generic refusal: never reveal which agents or integrations exist.
      await ctx.reply(t('run-denied'));
    } else if (error instanceof AgentSelectionRequiredError) {
      const choices = error.choices.map((choice) => `• ${choice.agentId} — ${choice.agentName}`).join('\n');
      await ctx.reply(t('run-choose-agent', { choices }));
    } else {
      const message = error instanceof Error ? error.message : String(error);
      await ctx.reply(t('run-failed', { message }));
    }
  } finally {
    // Always stop the typing indicator, even when the run threw.
    await feedback?.terminal('error').catch(() => undefined);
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
  const t = ctx.t ?? getDefaultTranslator();
  const locale = ctx.locale ?? 'en';
  if (!deps.media) {
    await handleTextMessage(deps, {
      chatId: ctx.chatId,
      userId: ctx.userId,
      isText: true,
      text: ctx.input.text,
      ...(ctx.messageId !== undefined ? { messageId: ctx.messageId } : {}),
      ...(ctx.chatType ? { chatType: ctx.chatType } : {}),
      ...(ctx.chatAction ? { chatAction: ctx.chatAction } : {}),
      locale,
      t,
      reply: ctx.reply,
    });
    return;
  }

  const routed = await routeInboundMessage(ctx.input, deps.media);
  if (routed.noticeKey) {
    await ctx.reply(t(routed.noticeKey));
    return;
  }
  await handleTextMessage(deps, {
    chatId: ctx.chatId,
    userId: ctx.userId,
    isText: true,
    text: routed.text,
    ...(ctx.messageId !== undefined ? { messageId: ctx.messageId } : {}),
    ...(ctx.chatType ? { chatType: ctx.chatType } : {}),
    ...(routed.kind === 'image' ? { chatAction: 'upload_photo' as const } : {}),
    locale,
    t,
    reply: ctx.reply,
  });
}
