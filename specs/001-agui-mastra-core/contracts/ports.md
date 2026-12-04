# Contract: Shared Ports & SPIs (`packages/shared`)

Injection points that decouple the gateway from concrete infrastructure. Implementations are provided
by the gateway (Redis) or the Mastra server.

```ts
// packages/shared/src/ports/agent-target-resolver.ts
export interface AgentTarget {
  agentId: string;
  agentName: string;
  endpoint: string;            // AG-UI HTTP endpoint
  headers?: Record<string, string>; // auth headers; never logged
}

export interface AgentTargetResolver {
  /** Resolve the agent for a turn. F001: static from env; F002: JWT-based. */
  resolve(ctx: { threadId: string; signal?: AbortSignal }): Promise<AgentTarget>;
}

// packages/shared/src/ports/core-session-store.ts
export interface SessionMessage {
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  timestamp: string; // ISO-8601
}

export interface CoreSessionStore {
  /** Acquire per-thread lock; resolves true if acquired, false if already held. */
  acquireLock(threadId: string, ownerRunId: string, ttlMs: number): Promise<boolean>;
  /** Release only if owned by ownerRunId (compare-and-delete). */
  releaseLock(threadId: string, ownerRunId: string): Promise<void>;
  /** Recent history (oldest→newest), limited by depth. */
  getHistory(threadId: string, limit: number): Promise<SessionMessage[]>;
  appendMessages(threadId: string, messages: SessionMessage[]): Promise<void>;
  /** Apply JSON Patch (RFC 6902) deltas to stored state; return new snapshot. */
  applyStateDelta(threadId: string, delta: unknown): Promise<unknown>;
  getState(threadId: string): Promise<unknown | null>;
}

// packages/shared/src/ports/trace-store.ts
export interface TraceStore {
  /** Persist an already-masked RunTrace with retention (20h). */
  save(trace: RunTrace): Promise<void>;
  get(traceId: string): Promise<RunTrace | null>;
  /** Last trace for a thread (default for /inspect). */
  getLast(threadId: string): Promise<RunTrace | null>;
}
```

## Rules

- `acquireLock` uses Redis `SET key owner NX PX ttl`; `releaseLock` uses a Lua compare-and-delete.
- `TraceStore.save` MUST receive a masked trace; masking happens in `packages/shared/trace` before the
  call (single chokepoint).
- Implementations MUST NOT throw raw secrets in errors/logs.
