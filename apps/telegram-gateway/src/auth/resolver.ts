import {
  AccessDeniedError,
  AgentSelectionRequiredError,
  canUseAgent,
  exposedHitlTools,
  resolveAccess,
} from '@shared/access';
import { signToken } from '@shared/auth/token';
import type { AgentTarget } from '@shared/contracts/agent';
import type { AgentTargetResolver } from '@shared/ports/agent-target-resolver';
import type { AppConfig } from '../config/env';
import type { AgentSelectionStore } from '../session/agent-selection-store';

export interface ResolverDeps {
  config: AppConfig;
  selection: AgentSelectionStore;
  /** Set for dedicated bots: the agent is locked and never falls back. */
  fixedAgentId?: string;
}

const chatIdOf = (threadId: string): string => threadId.split(':')[0] ?? '0';

/**
 * Resolves the target for a turn: role check → conversation selection →
 * platform default, and signs the ephemeral identity token for the run.
 */
export class ConfigAgentTargetResolver implements AgentTargetResolver {
  constructor(private readonly deps: ResolverDeps) {}

  async signFor(userId: string, chatId: string, agentId?: string): Promise<string | undefined> {
    const auth = this.deps.config.SYSTEM_CONFIG.gateway.auth;
    if (!auth) return undefined;
    const decision = resolveAccess(this.deps.config.SYSTEM_CONFIG, userId);
    return signToken(
      {
        sub: userId,
        roles: [...decision.roles],
        chatId,
        ...(agentId ? { agentId } : {}),
      },
      auth.jwtSecret,
      auth.jwtTtlSeconds,
    );
  }

  async resolve(ctx: {
    threadId: string;
    userId?: string;
    requestedAgentId?: string;
    signal?: AbortSignal;
  }): Promise<AgentTarget> {
    const system = this.deps.config.SYSTEM_CONFIG;
    const userId = ctx.userId ?? '0';
    const decision = resolveAccess(system, userId);
    if (decision.denied) throw new AccessDeniedError();

    const permitted = system.mastra.agents.filter((agent) => canUseAgent(system, decision, agent.id));
    if (permitted.length === 0) throw new AccessDeniedError();

    const selected = await this.deps.selection.get(ctx.threadId);
    let agentId =
      this.deps.fixedAgentId ??
      ctx.requestedAgentId ??
      selected ??
      system.mastra.defaultAgent;

    if (!canUseAgent(system, decision, agentId)) {
      if (this.deps.fixedAgentId) throw new AccessDeniedError();
      if (canUseAgent(system, decision, system.mastra.defaultAgent)) {
        agentId = system.mastra.defaultAgent;
      } else {
        throw new AgentSelectionRequiredError(
          permitted.map((agent) => ({ agentId: agent.id, agentName: agent.name })),
        );
      }
    }

    const agent = system.mastra.agents.find((candidate) => candidate.id === agentId);
    if (!agent) throw new AccessDeniedError();

    const token = await this.signFor(userId, chatIdOf(ctx.threadId), agent.id);
    return {
      agentId: agent.id,
      agentName: agent.name,
      endpoint: this.deps.config.AGUI_ENDPOINT,
      ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
      tools: exposedHitlTools(system, agent.id),
    };
  }
}
