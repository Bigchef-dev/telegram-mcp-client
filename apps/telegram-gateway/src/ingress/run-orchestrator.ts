import {
  isActivity,
  isClientToolEvent,
  isCustom,
  isHitl,
  isStateDelta,
  isTextMessageContent,
  isToolCallArgs,
  isToolCallEnd,
  isToolCallStart,
  TELEGRAM_OUTBOUND_EVENT,
  type AgUiEvent,
} from '@shared/contracts/agui-events';
import { HitlSuspensionEventSchema, type HitlSuspensionKind } from '@shared/hitl/protocol';
import { PendingClientToolSchema, type PendingClientTool } from '@shared/contracts/client-tools';
import { A2aRecordSchema, type A2aRecord, type HitlRecord } from '@shared/contracts/run-trace';
import { describeCurrentTime, DEFAULT_TIMEZONE } from '@shared/time';
import type { OutboundDispatcher } from '@shared/ports/outbound-dispatcher';
import type { OutboundRecord } from '@shared/contracts/run-trace';
import type { OutboundGuardrails } from '../outbound/guardrails';
import type { AgentTarget } from '@shared/contracts/agent';
import type {
  ChatActionRecord,
  ClientToolResult,
  ReactionRecord,
  RunTraceStatus,
} from '@shared/contracts/run-trace';
import type { CoreSessionStore, SessionMessage } from '@shared/ports/core-session-store';
import type { TraceStore } from '@shared/ports/trace-store';
import type { AgUiClient } from '../agui/client';
import type { MessageRenderer } from '../egress/renderer';
import { buildRunTrace } from '../trace/run-trace-builder';
import { getDefaultTranslator, type TranslateFn } from '../i18n';

export interface OutboundRuntime {
  dispatcher: OutboundDispatcher;
  guardrails: OutboundGuardrails;
  chatId: string;
}

export interface HitlPresenter {
  present(
    chatId: string,
    threadId: string,
    userId: string,
    event: import('@shared/hitl/protocol').HitlSuspensionEvent,
    locale?: string,
  ): Promise<{
    decision: 'approve' | 'deny' | 'select';
    value?: string;
    userId: string;
    decidedAt: string;
  } | null>;
}

export interface OrchestratorDeps {
  agui: AgUiClient;
  session: CoreSessionStore;
  traces: TraceStore;
  historyDepth: number;
  /** IANA time zone used to describe the current date to the agent. */
  timezone?: string;
  outbound?: OutboundRuntime;
  hitl?: HitlPresenter;
}

export interface RunTurnInput {
  traceId: string;
  threadId: string;
  chatId?: string;
  userId?: string;
  /** Locale resolved for the turn (for translated stream text). */
  locale?: string;
  /** Translator bound to the locale. */
  t?: TranslateFn;
  agentId: string;
  agent: AgentTarget;
  userText: string;
  /** Explicit transcript for a follow-up run; when omitted, history+userText are used. */
  messages?: SessionMessage[];
  /** Keep the renderer open for a follow-up client-tool run. */
  deferFinalize?: boolean;
  onPendingClientTools?: (tools: PendingClientTool[]) => void;
  /** Results collected across follow-up runs, recorded on the final trace. */
  clientToolResults?: ClientToolResult[];
  reactionRecords?: ReactionRecord[];
  chatActionRecords?: ChatActionRecord[];
  renderer: MessageRenderer;
  signal: AbortSignal;
}

const activityLabel = (event: AgUiEvent): string => {
  return typeof event.activityType === 'string' ? event.activityType : 'activity';
};

const toAgUiMessages = (messages: SessionMessage[]): Array<Record<string, unknown>> =>
  messages.map((message, index) => ({
    id: message.id ?? `m-${index}`,
    role: message.role,
    content: message.content ?? '',
    ...(message.toolCallId ? { toolCallId: message.toolCallId } : {}),
    ...(message.toolName ? { toolName: message.toolName } : {}),
    ...(message.toolCalls ? { toolCalls: message.toolCalls } : {}),
    ...(message.error ? { error: message.error } : {}),
  }));

const classifyFailure = (signal: AbortSignal, error: unknown): RunTraceStatus => {
  const reason = signal.aborted ? signal.reason : error;
  const message = reason instanceof Error ? reason.message : String(reason);
  if (message === 'run-timeout') return 'timeout';
  if (signal.aborted) return 'interrupted';
  return 'error';
};

export async function runTurn(deps: OrchestratorDeps, input: RunTurnInput): Promise<RunTraceStatus> {
  const t = input.t ?? getDefaultTranslator();
  const startedAt = Date.now();
  const events: AgUiEvent[] = [];
  const toolNames = new Map<string, string>();
  const outboundRecords: OutboundRecord[] = [];
  const hitlRecords: HitlRecord[] = [];
  const a2aRecords: A2aRecord[] = [];
  let status: RunTraceStatus = 'success';
  const pendingClientTools: PendingClientTool[] = [];

  let messages = input.messages;
  if (!messages) {
    const previous = await deps.session.getHistory(input.threadId, deps.historyDepth);
    const userMessage: SessionMessage = {
      id: `user-${startedAt}`,
      role: 'user',
      content: input.userText,
      timestamp: new Date(startedAt).toISOString(),
    };
    await deps.session.appendMessages(input.threadId, [userMessage]);
    messages = [...previous, userMessage];
  }
  await input.renderer.start();

  try {
    const initialState = (await deps.session.getState(input.threadId)) ?? {};
    const stream = deps.agui.stream({
      endpoint: input.agent.endpoint,
      headers: { ...(input.agent.headers ?? {}), 'X-Trace-Id': input.traceId },
      body: {
        threadId: input.threadId,
        runId: input.traceId,
        messages: toAgUiMessages(messages),
        state: initialState,
        tools: input.agent.tools ?? [],
        context: [
          {
            description: 'current_datetime',
            value: describeCurrentTime(new Date(startedAt), deps.timezone ?? DEFAULT_TIMEZONE),
          },
        ],
      },
      signal: input.signal,
    });

    for await (const event of stream) {
      events.push(event);
      if (isToolCallStart(event)) {
        toolNames.set(event.toolCallId, event.toolCallName);
        input.renderer.addActivity({
          stepId: event.toolCallId,
          label: event.toolCallName,
          status: 'running',
        });
      } else if (isToolCallArgs(event)) {
        const label = toolNames.get(event.toolCallId) ?? 'tool';
        input.renderer.addActivity({
          stepId: event.toolCallId,
          label,
          status: 'running',
          argumentsSummary: event.delta,
        });
      } else if (isToolCallEnd(event)) {
        const label = toolNames.get(event.toolCallId) ?? 'tool';
        input.renderer.addActivity({
          stepId: event.toolCallId,
          label,
          status: 'done',
        });
      } else if (isTextMessageContent(event)) {
        input.renderer.appendText(event.delta);
      } else if (isStateDelta(event)) {
        await deps.session.applyStateDelta(input.threadId, event.delta);
      } else if (isActivity(event)) {
        input.renderer.addActivity({
          stepId: `activity-${events.length}`,
          label: activityLabel(event),
          status: 'running',
        });
      } else if (isClientToolEvent(event)) {
        const parsed = PendingClientToolSchema.safeParse(event.value);
        if (parsed.success) {
          pendingClientTools.push(parsed.data);
          input.renderer.addActivity({
            stepId: parsed.data.toolCallId,
            label: parsed.data.name,
            status: 'running',
          });
          input.onPendingClientTools?.(pendingClientTools);
        } else {
          input.renderer.addActivity({
            stepId: `invalid-client-tool-${events.length}`,
            label: 'invalid client tool request',
            status: 'error',
          });
        }
      } else if (isCustom(event) && event.name === TELEGRAM_OUTBOUND_EVENT) {
        input.renderer.addActivity({
          stepId: `legacy-outbound-${events.length}`,
          label: 'telegram.outbound (unsupported)',
          status: 'error',
        });
        input.renderer.appendText(`\n\n${t('run-outbound-unsupported')}`);
      } else if (isCustom(event) && event.name === 'telegram.a2a') {
        const record = A2aRecordSchema.safeParse(event.value);
        if (record.success) a2aRecords.push(record.data);
      } else if (isHitl(event)) {
        const suspension = HitlSuspensionEventSchema.safeParse(event.value);
        if (!suspension.success) {
          input.renderer.addActivity('⚠️ invalid human validation request');
        } else if (deps.hitl && input.chatId && input.userId) {
          const kind: HitlSuspensionKind = suspension.data.kind;
          void deps.hitl
            .present(input.chatId, input.threadId, input.userId, suspension.data, input.locale)
            .then((outcome) => {
              if (!outcome) return;
              hitlRecords.push({
                suspensionId: suspension.data.suspensionId,
                kind,
                decision: outcome.decision,
                ...(suspension.data.summary ? { summary: suspension.data.summary } : {}),
                ...(suspension.data.context ? { context: suspension.data.context } : {}),
                decidedBy: outcome.userId,
                decidedAt: outcome.decidedAt,
              });
            })
            .catch(() => undefined);
        }
      }
    }
  } catch (error) {
    status = classifyFailure(input.signal, error);
    const reason = input.signal.aborted ? input.signal.reason : error;
    const message = reason instanceof Error ? reason.message : String(reason);
    if (status === 'error') {
      input.renderer.appendText(`\n\n${t('run-failed', { message })}`);
    } else if (status === 'timeout') {
      input.renderer.appendText(`\n\n${t('run-timeout')}`);
    }
  }

  const endedAt = Date.now();
  input.renderer.setHeaderState(
    status === 'success' ? 'success' : status === 'interrupted' ? 'interrupted' : 'error',
  );
  if (input.deferFinalize) {
    await input.renderer.stop();
  } else {
    await input.renderer.finalize();
  }

  const answer = input.renderer.getBody();
  if (answer && !input.deferFinalize) {
    await deps.session.appendMessages(input.threadId, [
      { id: `assistant-${endedAt}`, role: 'assistant', content: answer, timestamp: new Date(endedAt).toISOString() },
    ]);
  }

  const stateSnapshot = await deps.session.getState(input.threadId);
  const trace = buildRunTrace({
    traceId: input.traceId,
    threadId: input.threadId,
    agentId: input.agentId,
    startedAt,
    endedAt,
    status,
    events,
    outbound: outboundRecords,
    hitl: hitlRecords,
    a2a: a2aRecords,
    clientTools: input.clientToolResults ?? [],
    reactions: input.reactionRecords ?? [],
    chatActions: input.chatActionRecords ?? [],
    render: input.renderer.getRenderRecord(),
    stateSnapshot,
  });
  await deps.traces.save(trace);
  return status;
}

