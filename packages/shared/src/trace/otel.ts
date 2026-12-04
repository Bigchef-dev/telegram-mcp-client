import type { RunTrace } from '../contracts/run-trace';

export interface OtelSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes: Record<string, string | number | boolean>;
}

export interface OtelResourceSpans {
  resource: { attributes: Record<string, string> };
  scopeSpans: Array<{ scope: { name: string }; spans: OtelSpan[] }>;
}

const toUnixNano = (iso: string): string => (BigInt(Date.parse(iso)) * 1_000_000n).toString();

const spanIdFor = (seed: string): string => {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
};

/** Maps a RunTrace to an OTLP-JSON-compatible span tree (root run span + tool spans). */
export function traceToOtel(trace: RunTrace): OtelResourceSpans {
  const rootSpanId = spanIdFor(`${trace.traceId}:root`);
  const spans: OtelSpan[] = [
    {
      traceId: trace.traceId,
      spanId: rootSpanId,
      name: 'agui.run',
      startTimeUnixNano: toUnixNano(trace.startedAt),
      endTimeUnixNano: toUnixNano(trace.endedAt),
      attributes: {
        'agui.thread_id': trace.threadId,
        'agui.agent_id': trace.agentId,
        'agui.status': trace.status,
        'agui.duration_ms': trace.durationMs,
      },
    },
  ];

  for (const sent of trace.outbound) {
    spans.push({
      traceId: trace.traceId,
      spanId: spanIdFor(`${trace.traceId}:out:${sent.instructionId}`),
      parentSpanId: rootSpanId,
      name: `telegram.outbound.${sent.kind}`,
      startTimeUnixNano: toUnixNano(sent.sentAt ?? trace.endedAt),
      endTimeUnixNano: toUnixNano(sent.sentAt ?? trace.endedAt),
      attributes: {
        'telegram.outbound.status': sent.status,
        'telegram.outbound.kind': sent.kind,
        ...(sent.telegramMessageId !== undefined
          ? { 'telegram.message_id': sent.telegramMessageId }
          : {}),
        ...(sent.errorCode ? { 'telegram.error_code': sent.errorCode } : {}),
      },
    });
  }

  for (const call of trace.toolCalls) {
    spans.push({
      traceId: trace.traceId,
      spanId: spanIdFor(`${trace.traceId}:${call.toolCallId}`),
      parentSpanId: rootSpanId,
      name: `tool.${call.name}`,
      startTimeUnixNano: toUnixNano(call.startedAt),
      endTimeUnixNano: toUnixNano(call.endedAt ?? call.startedAt),
      attributes: {
        'agui.tool_call_id': call.toolCallId,
        'agui.tool_status': call.status,
      },
    });
  }

  return {
    resource: { attributes: { 'service.name': 'telegram-gateway' } },
    scopeSpans: [{ scope: { name: 'agui-mastra-bridge' }, spans }],
  };
}
