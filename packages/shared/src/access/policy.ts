import { HITL_TOOL_NAMES, type HitlToolName } from '../hitl/catalog';
import type { AgentDefinition, SystemConfig } from '../config/schema';
import type { AccessDecision } from './resolve';

const isLocal = (agent: AgentDefinition): agent is Extract<AgentDefinition, { type: 'mastra-local' }> =>
  agent.type === 'mastra-local';

export const findAgent = (config: SystemConfig, agentId: string): AgentDefinition | undefined =>
  config.mastra.agents.find((agent) => agent.id === agentId);

/**
 * Agent access = role grants ∩ per-agent `allowedRoles` (least privilege, FR-019).
 * Unknown agents resolve to "denied", never to an error at request time.
 */
export function canUseAgent(
  config: SystemConfig,
  decision: AccessDecision,
  agentId: string,
): boolean {
  if (decision.denied) return false;
  const agent = findAgent(config, agentId);
  if (!agent) return false;
  if (!decision.allowedAgents.has(agentId)) return false;
  if (agent.allowedRoles.length === 0) return true;
  return agent.allowedRoles.some((role) => decision.roles.includes(role));
}

/** Integrations usable for a run: agent declarations ∩ role grants (FR-022). */
export function effectiveServers(
  config: SystemConfig,
  decision: AccessDecision,
  agentId: string,
): string[] {
  if (decision.denied) return [];
  const agent = findAgent(config, agentId);
  if (!agent || !isLocal(agent)) return [];
  return agent.mcpServers.filter((serverId) => decision.allowedServers.has(serverId));
}

/** Interaction tools the operator authorised for this agent (FR-023). */
export function exposedHitlTools(config: SystemConfig, agentId: string): HitlToolName[] {
  const agent = findAgent(config, agentId);
  if (!agent || !isLocal(agent)) return [];
  return agent.hitlTools.filter((tool): tool is HitlToolName =>
    (HITL_TOOL_NAMES as readonly string[]).includes(tool),
  );
}
