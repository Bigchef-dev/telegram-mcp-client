import {
  isActivity,
  isCustom,
  isHitl,
  isStateDelta,
  isTextMessageContent,
  isToolCallEnd,
  isToolCallStart,
  TELEGRAM_OUTBOUND_EVENT,
  type AgUiEvent,
} from '@shared/contracts/agui-events';
import { HitlSuspensionEventSchema, type HitlSuspensionKind } from '@shared/hitl/protocol';
import { A2aRecordSchema, type A2aRecord, type HitlRecord } from '@shared/contracts/run-trace';
import {
  parseOutboundInstruction,
  type OutboundMessageInstruction,
} from '@shared/contracts/telegram-outbound';
import { describeCurrentTime, DEFAULT_TIMEZONE } from '@shared/time';
import type { OutboundDispatcher } from '@shared/ports/outbound-dispatcher';
import type { OutboundRecord } from '@shared/contracts/run-trace';
import type { OutboundGuardrails } from '../outbound/guardrails';
import type { AgentTarget } from '@shared/contracts/agent';
import type { RunTraceStatus } from '@shared/contracts/run-trace';
import type { CoreSessionStore } from '@shared/ports/core-session-store';
import type { TraceStore } from '@shared/ports/trace-store';
import type { AgUiClient } from '../agui/client';
import type { MessageRenderer } from '../egress/renderer';
import { buildRunTrace } from '../trace/run-trace-builder';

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
  agentId: string;
  agent: AgentTarget;
  userText: string;
  renderer: MessageRenderer;
  signal: AbortSignal;
}

const activityLabel = (event: AgUiEvent): string => {
  const label = typeof event.activityType === 'string' ? event.activityType : 'activity';
  return `⚙️ ${label}`;
};

const classifyFailure = (signal: AbortSignal, error: unknown): RunTraceStatus => {
  const reason = signal.aborted ? signal.reason : error;
  const message = reason instanceof Error ? reason.message : String(reason);
  if (message === 'run-timeout') return 'timeout';
  if (signal.aborted) return 'interrupted';
  return 'error';
};

export async function runTurn(deps: OrchestratorDeps, input: RunTurnInput): Promise<RunTraceStatus> {
  const startedAt = Date.now();
  const events: AgUiEvent[] = [];
  const outboundRecords: OutboundRecord[] = [];
  const hitlRecords: HitlRecord[] = [];
  const a2aRecords: A2aRecord[] = [];
  let status: RunTraceStatus = 'success';

  const history = await deps.session.getHistory(input.threadId, deps.historyDepth);
  await deps.session.appendMessages(input.threadId, [
    { role: 'user', content: input.userText, timestamp: new Date(startedAt).toISOString() },
  ]);
  await input.renderer.start();

  try {
    const initialState = (await deps.session.getState(input.threadId)) ?? {};
    const stream = deps.agui.stream({
      endpoint: input.agent.endpoint,
      headers: { ...(input.agent.headers ?? {}), 'X-Trace-Id': input.traceId },
      body: {
        threadId: input.threadId,
        runId: input.traceId,
        messages: [...history, { role: 'user', content: input.userText }],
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
        input.renderer.addActivity(`🔧 ${event.toolCallName}`);
      } else if (isToolCallEnd(event)) {
        input.renderer.addActivity('✅ tool done');
      } else if (isTextMessageContent(event)) {
        input.renderer.appendText(event.delta);
      } else if (isStateDelta(event)) {
        await deps.session.applyStateDelta(input.threadId, event.delta);
      } else if (isActivity(event)) {
        input.renderer.addActivity(activityLabel(event));
      } else if (isCustom(event) && event.name === TELEGRAM_OUTBOUND_EVENT) {
        await handleOutboundEvent(deps.outbound, event.value, outboundRecords, input.renderer);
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
            .present(input.chatId, input.threadId, input.userId, suspension.data)
            .then((outcome) => {
              if (!outcome) return;
              hitlRecords.push({
                suspensionId: suspension.data.suspensionId,
                kind,
                decision: outcome.decision,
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
      input.renderer.appendText(`\n\n⚠️ Run failed: ${message}`);
    } else if (status === 'timeout') {
      input.renderer.appendText('\n\n⏱️ Run timed out.');
    }
  }

  const endedAt = Date.now();
  await input.renderer.finalize();

  const answer = input.renderer.getBody();
  if (answer) {
    await deps.session.appendMessages(input.threadId, [
      { role: 'assistant', content: answer, timestamp: new Date(endedAt).toISOString() },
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
    stateSnapshot,
  });
  await deps.traces.save(trace);
  return status;
}


async function handleOutboundEvent(
  outbound: OutboundRuntime | undefined,
  rawValue: unknown,
  records: OutboundRecord[],
  renderer: MessageRenderer,
): Promise<void> {
  if (!outbound) return;

  let instruction: OutboundMessageInstruction;
  try {
    instruction = parseOutboundInstruction(rawValue);
  } catch {
    renderer.appendText('\n\n⚠️ Invalid outbound message rejected.');
    return;
  }

  const decision = outbound.guardrails.check(instruction);
  if (!decision.ok) {
    if (!decision.ignored) {
      renderer.addActivity(`⚠️ ${decision.reason}`);
      renderer.appendText(`\n\n⚠️ ${decision.reason}`);
    }
    return;
  }

  outbound.guardrails.markAccepted(instruction.instructionId);
  const result = await outbound.dispatcher.dispatch(instruction, {
    threadId: instruction.threadId,
    chatId: outbound.chatId,
  });
  records.push({
    instructionId: instruction.instructionId,
    kind: instruction.kind,
    status: result.status,
    ...(result.telegramMessageId !== undefined
      ? { telegramMessageId: result.telegramMessageId }
      : {}),
    ...(result.errorCode !== undefined ? { errorCode: result.errorCode } : {}),
    ...(result.status === 'sent' ? { sentAt: new Date().toISOString() } : {}),
    payload: instruction,
  });
  if (result.status === 'sent') {
    renderer.addActivity(`📤 sent ${instruction.kind}`);
  } else {
    const detail = result.errorCode ?? result.status;
    renderer.addActivity(`⚠️ ${result.status} ${instruction.kind}`);
    renderer.appendText(`\n\n⚠️ Could not send ${instruction.kind}: ${detail}`);
  }
}
