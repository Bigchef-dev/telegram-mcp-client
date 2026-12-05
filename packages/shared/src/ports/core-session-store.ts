export interface SessionToolCall {
  id: string;
  name: string;
  args: unknown;
}

export interface SessionMessage {
  id?: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  timestamp: string;
  toolCallId?: string;
  toolName?: string;
  toolCalls?: SessionToolCall[];
  error?: string;
}

export interface CoreSessionStore {
  /** Acquire a per-thread lock; true if acquired, false if already held. */
  acquireLock(threadId: string, ownerRunId: string, ttlMs: number): Promise<boolean>;
  /** Release only if owned by ownerRunId (compare-and-delete). */
  releaseLock(threadId: string, ownerRunId: string): Promise<void>;
  /** Unconditionally clear a thread lock (used by /stop and stale-lock recovery). */
  forceReleaseLock(threadId: string): Promise<void>;
  /** Recent history, oldest -> newest, limited by depth. */
  getHistory(threadId: string, limit: number): Promise<SessionMessage[]>;
  appendMessages(threadId: string, messages: SessionMessage[]): Promise<void>;
  /** Apply JSON Patch (RFC 6902) deltas to the stored state; return new snapshot. */
  applyStateDelta(threadId: string, delta: unknown): Promise<unknown>;
  getState(threadId: string): Promise<unknown | null>;
  /** Clear stored history + state for a thread (used by /clear). */
  clearThread(threadId: string): Promise<void>;
}
