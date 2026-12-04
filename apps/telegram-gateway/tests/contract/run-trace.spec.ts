import { describe, expect, it } from 'vitest';
import { RunTraceSchema } from '@shared/contracts/run-trace';
import { buildRunTrace } from '../../src/trace/run-trace-builder';

describe('RunTrace contract', () => {
  it('produces a schema-valid, secret-free trace with strictly increasing seq', () => {
    const trace = buildRunTrace({
      traceId: 't3',
      threadId: '1:2',
      agentId: 'agent-a',
      startedAt: Date.now(),
      endedAt: Date.now() + 5,
      status: 'success',
      events: [
        {
          type: 'TOOL_CALL_START',
          toolCallId: 'c1',
          toolCallName: 'http',
          input: { headers: { authorization: 'Bearer abcdef' } },
        },
        { type: 'TOOL_CALL_END', toolCallId: 'c1', result: { token: 'sk-ABCDEFGHIJKLMNOP1234' } },
      ],
      stateSnapshot: {},
    });

    expect(() => RunTraceSchema.parse(trace)).not.toThrow();
    const seqs = trace.events.map((e) => e.seq);
    for (let i = 1; i < seqs.length; i += 1) {
      expect(seqs[i]!).toBeGreaterThan(seqs[i - 1]!);
    }
    const json = JSON.stringify(trace);
    expect(json).not.toContain('Bearer abcdef');
    expect(json).not.toContain('sk-ABCDEFGHIJKLMNOP1234');
  });
});
