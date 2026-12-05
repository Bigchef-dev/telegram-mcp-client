import { describe, expect, it } from 'vitest';
import { traceToOtel } from '@shared/trace/otel';
import type { RunTrace } from '@shared/contracts/run-trace';

const trace: RunTrace = {
  traceId: 'trace-1',
  threadId: '42:7',
  agentId: 'agent-a',
  startedAt: '2026-01-01T00:00:00.000Z',
  endedAt: '2026-01-01T00:00:02.000Z',
  durationMs: 2000,
  status: 'success',
  events: [],
  hitl: [],
  a2a: [],
  toolCalls: [
    {
      toolCallId: 'tc1',
      name: 'search',
      status: 'success',
      startedAt: '2026-01-01T00:00:01.000Z',
      endedAt: '2026-01-01T00:00:01.500Z',
    },
  ],
  outbound: [],
  clientTools: [],
  reactions: [],
  chatActions: [],
  verbose: false,
  stateSnapshot: null,
  masking: { applied: true, fields: [] },
};

describe('traceToOtel', () => {
  it('produces a root span plus one span per tool call', () => {
    const out = traceToOtel(trace);
    const spans = out.scopeSpans[0]?.spans ?? [];
    expect(spans).toHaveLength(2);
    expect(spans[0]?.name).toBe('agui.run');
    expect(spans[1]?.name).toBe('tool.search');
    expect(spans[1]?.parentSpanId).toBe(spans[0]?.spanId);
  });
});
