import {
  isToolCallEnd,
  isToolCallStart,
  type AgUiEvent,
} from '@shared/contracts/agui-events';
import {
  RunTraceSchema,
  type A2aRecord,
  type HitlRecord,
  type OutboundRecord,
  type ClientToolResult,
  type RenderRecord,
  type ReactionRecord,
  type ChatActionRecord,
  type RunTrace,
  type RunTraceStatus,
  type ToolCallRecord,
} from '@shared/contracts/run-trace';
import { maskSecrets } from '@shared/trace/mask';

export interface BuildTraceInput {
  traceId: string;
  threadId: string;
  agentId: string;
  startedAt: number;
  endedAt: number;
  status: RunTraceStatus;
  events: AgUiEvent[];
  stateSnapshot: unknown;
  outbound?: OutboundRecord[];
  clientTools?: ClientToolResult[];
  render?: RenderRecord;
  reactions?: ReactionRecord[];
  chatActions?: ChatActionRecord[];
  verbose?: boolean;
  hitl?: HitlRecord[];
  a2a?: A2aRecord[];
}

const deriveToolCalls = (events: AgUiEvent[], startedIso: string): ToolCallRecord[] => {
  const records = new Map<string, ToolCallRecord>();
  for (const event of events) {
    if (isToolCallStart(event)) {
      records.set(event.toolCallId, {
        toolCallId: event.toolCallId,
        name: event.toolCallName,
        status: 'running',
        startedAt: startedIso,
        input: event.input,
      });
    } else if (isToolCallEnd(event)) {
      const existing = records.get(event.toolCallId);
      if (existing) {
        records.set(event.toolCallId, {
          ...existing,
          status: 'success',
          endedAt: new Date().toISOString(),
          output: event.result,
        });
      }
    }
  }
  return [...records.values()];
};

/** Builds a validated, secret-masked RunTrace from collected events. */
export function buildRunTrace(input: BuildTraceInput): RunTrace {
  const startedIso = new Date(input.startedAt).toISOString();
  const endedIso = new Date(input.endedAt).toISOString();
  const eventsWithSeq = input.events.map((event, index) => ({ ...event, seq: index }));
  const toolCalls = deriveToolCalls(input.events, startedIso);

  const masked = maskSecrets({
    events: eventsWithSeq,
    toolCalls,
    outbound: input.outbound ?? [],
    clientTools: input.clientTools ?? [],
    ...(input.render ? { render: input.render } : {}),
    reactions: input.reactions ?? [],
    chatActions: input.chatActions ?? [],
    verbose: input.verbose ?? false,
    hitl: input.hitl ?? [],
    a2a: input.a2a ?? [],
    stateSnapshot: input.stateSnapshot ?? null,
  });
  const maskedValue = masked.value as {
    events: unknown;
    toolCalls: unknown;
    outbound: unknown;
    clientTools: unknown;
    render?: unknown;
    reactions: unknown;
    chatActions: unknown;
    verbose: unknown;
    hitl: unknown;
    a2a: unknown;
    stateSnapshot: unknown;
  };

  const trace: RunTrace = {
    traceId: input.traceId,
    threadId: input.threadId,
    agentId: input.agentId,
    startedAt: startedIso,
    endedAt: endedIso,
    durationMs: Math.max(0, input.endedAt - input.startedAt),
    status: input.status,
    events: maskedValue.events as RunTrace['events'],
    toolCalls: maskedValue.toolCalls as RunTrace['toolCalls'],
    outbound: maskedValue.outbound as RunTrace['outbound'],
    clientTools: maskedValue.clientTools as RunTrace['clientTools'],
    ...(input.render ? { render: input.render } : {}),
    reactions: maskedValue.reactions as RunTrace['reactions'],
    chatActions: maskedValue.chatActions as RunTrace['chatActions'],
    verbose: maskedValue.verbose as RunTrace['verbose'],
    hitl: maskedValue.hitl as RunTrace['hitl'],
    a2a: maskedValue.a2a as RunTrace['a2a'],
    stateSnapshot: maskedValue.stateSnapshot ?? null,
    masking: { applied: true, fields: masked.fields },
  };

  return RunTraceSchema.parse(trace);
}
