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

  it('records client tools, render, feedback, HITL context and poll metadata without secrets', () => {
    const trace = buildRunTrace({
      traceId: 't4',
      threadId: '1:2',
      agentId: 'agent-a',
      startedAt: Date.now(),
      endedAt: Date.now() + 10,
      status: 'success',
      events: [],
      stateSnapshot: {},
      clientTools: [
        {
          toolCallId: 'call-1',
          name: 'telegram_send_poll',
          status: 'sent',
          pollId: 'poll-1',
          telegramMessageId: 12,
          arguments: { token: 'sk-ABCDEFGHIJKLMNOP1234', question: 'Q?' },
        },
      ],
      render: { edits: 3, continuations: 1, tailTruncated: true, deletedMessageRecovered: false, finalChunks: 2 },
      reactions: [{ stage: 'received', applied: true }, { stage: 'success', applied: true }],
      chatActions: [{ action: 'typing', sentAt: new Date().toISOString() }],
      hitl: [
        {
          suspensionId: 'hitl-1',
          kind: 'confirm',
          decision: 'approve',
          summary: 'Validation requise',
          context: [{ label: 'Action', value: 'Supprimer' }],
        },
      ],
    });
    expect(() => RunTraceSchema.parse(trace)).not.toThrow();
    expect(trace.clientTools[0]).toMatchObject({ status: 'sent', pollId: 'poll-1', telegramMessageId: 12 });
    expect(trace.render).toMatchObject({ edits: 3, finalChunks: 2, tailTruncated: true });
    expect(trace.reactions).toHaveLength(2);
    expect(trace.chatActions[0]?.action).toBe('typing');
    expect(trace.hitl[0]?.context?.[0]?.label).toBe('Action');
    expect(JSON.stringify(trace)).not.toContain('sk-ABCDEFGHIJKLMNOP1234');
  });
});
