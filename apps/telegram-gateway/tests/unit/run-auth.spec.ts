import { describe, expect, it, vi } from 'vitest';
import type { AgUiEvent } from '@shared/contracts/agui-events';
import type { AgentTarget } from '@shared/contracts/agent';
import type { CoreSessionStore, SessionMessage } from '@shared/ports/core-session-store';
import type { RunTrace } from '@shared/contracts/run-trace';
import type { TraceStore } from '@shared/ports/trace-store';
import type { AgUiClient, RunRequest } from '../../src/agui/client';
import { runTurn } from '../../src/ingress/run-orchestrator';
import type { MessageRenderer } from '../../src/egress/renderer';

class MemorySession implements CoreSessionStore {
  async acquireLock(): Promise<boolean> {
    return true;
  }
  async releaseLock(): Promise<void> {}
  async forceReleaseLock(): Promise<void> {}
  async getHistory(): Promise<SessionMessage[]> {
    return [];
  }
  async appendMessages(): Promise<void> {}
  async applyStateDelta(_threadId: string, delta: unknown): Promise<unknown> {
    return delta;
  }
  async getState(): Promise<unknown | null> {
    return null;
  }
  async clearThread(): Promise<void> {}
}

class MemoryTraces implements TraceStore {
  saved: RunTrace[] = [];
  async save(trace: RunTrace): Promise<void> {
    this.saved.push(trace);
  }
  async get(): Promise<RunTrace | null> {
    return null;
  }
  async getLast(): Promise<RunTrace | null> {
    return null;
  }
}

const renderer = (): MessageRenderer =>
  ({
    start: vi.fn(async () => undefined),
    addActivity: vi.fn(),
    appendText: vi.fn(),
    finalize: vi.fn(async () => undefined),
    stop: vi.fn(async () => undefined),
    setHeaderState: vi.fn(),
    getBody: vi.fn(() => ''),
    getMessageId: vi.fn(() => null),
    getRenderRecord: vi.fn(() => ({
      edits: 0,
      continuations: 0,
      tailTruncated: false,
      deletedMessageRecovered: false,
      finalChunks: 1,
    })),
  }) as unknown as MessageRenderer;

const agent: AgentTarget = {
  agentId: 'calendar',
  agentName: 'Calendar',
  endpoint: 'http://agent/run',
  headers: { Authorization: 'Bearer user-token' },
  tools: ['telegram_confirm_action'],
};

const events: AgUiEvent[] = [
  { type: 'RUN_STARTED' },
  { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: 'hi' },
  { type: 'RUN_FINISHED' },
];

describe('run authorisation payload', () => {
  it('forwards the bearer token and the declared interaction tools', async () => {
    let captured: RunRequest | undefined;
    const agui: AgUiClient = {
      async *stream(request) {
        captured = request;
        for (const event of events) yield event;
      },
    };
    await runTurn(
      { agui, session: new MemorySession(), traces: new MemoryTraces(), historyDepth: 20 },
      {
        traceId: 'trace-1',
        threadId: '42:7',
        chatId: '42',
        userId: '7',
        agentId: agent.agentId,
        agent,
        userText: 'hello',
        renderer: renderer(),
        signal: new AbortController().signal,
      },
    );
    expect(captured?.headers).toMatchObject({
      Authorization: 'Bearer user-token',
      'X-Trace-Id': 'trace-1',
    });
    expect(captured?.body).toMatchObject({ tools: ['telegram_confirm_action'] });
  });
});
