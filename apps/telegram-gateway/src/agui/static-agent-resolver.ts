import type { AgentTargetResolver } from '@shared/ports/agent-target-resolver';
import type { AgentTarget } from '@shared/contracts/agent';

/** Static resolver: each bot is bound to a single agent declared in the system configuration. */
export class StaticAgentTargetResolver implements AgentTargetResolver {
  constructor(private readonly target: AgentTarget) {}

  async resolve(): Promise<AgentTarget> {
    return this.target;
  }
}
