import type { AgentTarget } from '../contracts/agent';

export type { AgentTarget } from '../contracts/agent';

/** Resolves the agent target for a turn. F001: static/env; F002: JWT-based. */
export interface AgentTargetResolver {
  resolve(ctx: { threadId: string; signal?: AbortSignal }): Promise<AgentTarget>;
}
