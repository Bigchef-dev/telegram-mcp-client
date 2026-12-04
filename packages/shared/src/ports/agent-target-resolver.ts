import type { AgentTarget } from '../contracts/agent';

export type { AgentTarget } from '../contracts/agent';

/** Resolves the agent target for a turn, including the caller's identity token. */
export interface AgentTargetResolver {
  resolve(ctx: {
    threadId: string;
    /** Telegram user id; required for role checks (Feature 004). */
    userId?: string;
    /** Explicit agent requested by the caller (dedicated bot or selection). */
    requestedAgentId?: string;
    signal?: AbortSignal;
  }): Promise<AgentTarget>;
}
