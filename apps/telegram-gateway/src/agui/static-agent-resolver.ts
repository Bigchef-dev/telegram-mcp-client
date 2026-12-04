import type { AgentTargetResolver } from '@shared/ports/agent-target-resolver';
import type { AgentTarget } from '@shared/contracts/agent';
import type { AppConfig } from '../config/env';

/** F001 static resolver: agent target read from environment configuration. */
export class StaticAgentTargetResolver implements AgentTargetResolver {
  constructor(private readonly config: AppConfig) {}

  async resolve(): Promise<AgentTarget> {
    return {
      agentId: this.config.AGENT_ID,
      agentName: this.config.AGENT_NAME,
      endpoint: this.config.AGUI_ENDPOINT,
    };
  }
}
