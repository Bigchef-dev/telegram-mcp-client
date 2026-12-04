import { describe, expect, it } from 'vitest';
import type { AgUiClient } from '../../src/agui/client';
import { MessageRenderer } from '../../src/egress/renderer';
import { runTurn } from '../../src/ingress/run-orchestrator';
import { FakeSender, MemSessionStore, MemTraceStore } from '../helpers';

const failingAgui: AgUiClient = {
  async *stream() {
    throw new Error('ECONNREFUSED 127.0.0.1:4111');
  },
};

describe('runTurn error surfacing', () => {
  it('shows the failure in the evolving message instead of only the header', async () => {
    const sender = new FakeSender();
    const renderer = new MessageRenderer({
      chatId: '1',
      agentName: 'Agent',
      sender,
      debounceMs: 5,
    });
    const status = await runTurn(
      { agui: failingAgui, session: new MemSessionStore(), traces: new MemTraceStore(), historyDepth: 20 },
      {
        traceId: 't1',
        threadId: '1:2',
        agentId: 'agent-a',
        agent: { agentId: 'agent-a', agentName: 'Agent', endpoint: 'http://127.0.0.1:4111/run' },
        userText: 'bonjour',
        renderer,
        signal: new AbortController().signal,
      },
    );
    expect(status).toBe('error');
    expect(renderer.getBody()).toContain('Run failed');
    expect(sender.sent[0]?.text).toContain('🤖');
    expect(sender.edits.at(-1)?.text).toContain('Run failed');
  });
});
