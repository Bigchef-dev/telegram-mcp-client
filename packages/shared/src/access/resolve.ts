import type { SystemConfig } from '../config/schema';

export interface AccessDecision {
  /** Roles granted to the identity, de-duplicated, order preserved. */
  roles: readonly string[];
  allowedAgents: ReadonlySet<string>;
  allowedServers: ReadonlySet<string>;
  /** No role grants anything: every request must be refused. */
  denied: boolean;
}

const WILDCARD = '*';

const expand = (grants: readonly string[], known: readonly string[]): Set<string> =>
  new Set(grants.includes(WILDCARD) ? known : grants);

/**
 * Identity → roles → permitted agents and integrations (FR-017…FR-021).
 * Pure: both services derive the same decision from the same document.
 */
export function resolveAccess(config: SystemConfig, userId: string): AccessDecision {
  const policy = config.accessControl;
  const agentIds = config.mastra.agents.map((agent) => agent.id);
  const serverIds = config.mastra.mcpServers.map((server) => server.id);

  if (!policy) {
    // Legacy behaviour: no policy section, every declared resource is a candidate.
    return {
      roles: config.gateway.auth?.defaultRoles ?? [],
      allowedAgents: new Set(agentIds),
      allowedServers: new Set(serverIds),
      denied: false,
    };
  }

  const mapped = policy.users?.[userId]?.roles;
  const roles = [...new Set(mapped ?? config.gateway.auth?.defaultRoles ?? [])];
  if (roles.length === 0) {
    return { roles: [], allowedAgents: new Set(), allowedServers: new Set(), denied: true };
  }

  const grants = roles
    .map((role) => policy.roles[role])
    .filter((grant): grant is { allowedAgents: string[]; allowedMcpServers: string[] } => Boolean(grant));

  const allowedAgents = expand(
    grants.flatMap((grant) => grant.allowedAgents),
    agentIds,
  );
  const allowedServers = expand(
    grants.flatMap((grant) => grant.allowedMcpServers),
    serverIds,
  );

  return {
    roles,
    allowedAgents,
    allowedServers,
    denied: allowedAgents.size === 0 && allowedServers.size === 0,
  };
}
