import { describe, expect, it } from 'vitest';
import { buildRunTrace } from '../../src/trace/run-trace-builder';

describe('buildRunTrace', () => {
  it('assigns ordered seq and masks nested secrets', () => {
    const trace = buildRunTrace({
      traceId: 't1',
      threadId: '1:2',
      agentId: 'agent-a',
      startedAt: Date.now(),
      endedAt: Date.now() + 10,
      status: 'success',
      events: [
        {
          type: 'TOOL_CALL_START',
          toolCallId: 'c1',
          toolCallName: 'http',
          input: { headers: { authorization: 'Bearer secret' } },
        },
        { type: 'TOOL_CALL_END', toolCallId: 'c1', result: { token: 'sk-ABCDEFGHIJKLMNOP1234' } },
      ],
      stateSnapshot: {},
    });

    expect(trace.events.map((e) => e.seq)).toEqual([0, 1]);
    expect(trace.toolCalls[0]?.input).toEqual({ headers: { authorization: '[REDACTED]' } });
    expect(trace.toolCalls[0]?.output).toEqual({ token: '[REDACTED]' });
    expect(JSON.stringify(trace)).not.toContain('sk-ABCDEFGHIJKLMNOP1234');
    expect(trace.masking.applied).toBe(true);
  });
});
