import type { z } from 'zod';
import type { AgentDefinition, SystemConfig } from './schema';

const isRemote = (agent: AgentDefinition): agent is Extract<AgentDefinition, { type: 'a2a-remote' }> =>
  agent.type === 'a2a-remote';

const WILDCARD = '*';

/** True when a grant list uses `*` together with explicit ids (ambiguous). */
export const hasMixedWildcard = (list: readonly string[]): boolean =>
  list.includes(WILDCARD) && list.length > 1;

/**
 * Referential integrity, uniqueness and graph rules (FR-005, FR-015, FR-017…FR-021,
 * FR-026, FR-027). Shape rules stay in `schema.ts`; each rule lives in one place.
 */
export function refineRelations(config: SystemConfig, ctx: z.RefinementCtx): void {
  const agents = config.mastra.agents;
  const agentIds = new Set(agents.map((agent) => agent.id));

  // Unique agent ids + default agent (FR-026).
  const seenAgentIds = new Set<string>();
  agents.forEach((agent, index) => {
    if (seenAgentIds.has(agent.id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['mastra', 'agents', index, 'id'],
        message: `duplicate agent id "${agent.id}"`,
      });
    }
    seenAgentIds.add(agent.id);
  });
  if (!agentIds.has(config.mastra.defaultAgent)) {
    ctx.addIssue({
      code: 'custom',
      path: ['mastra', 'defaultAgent'],
      message: `references unknown agent "${config.mastra.defaultAgent}"`,
    });
  }

  // Integration catalogue (FR-016).
  const seenServerIds = new Set<string>();
  config.mastra.mcpServers.forEach((server, index) => {
    if (seenServerIds.has(server.id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['mastra', 'mcpServers', index, 'id'],
        message: `duplicate MCP server id "${server.id}"`,
      });
    }
    seenServerIds.add(server.id);
  });
  const serverIds = new Set(config.mastra.mcpServers.map((server) => server.id));

  agents.forEach((agent, agentIndex) => {
    // Agent integration references (FR-010/FR-022).
    const declaredServers = 'mcpServers' in agent ? agent.mcpServers : [];
    declaredServers.forEach((serverId: string, refIndex: number) => {
      if (!serverIds.has(serverId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['mastra', 'agents', agentIndex, 'mcpServers', refIndex],
          message: `references unknown MCP server "${serverId}"`,
        });
      }
    });

    // Inline A2A peers: unique within the agent and never shadowing a catalogue agent (FR-015).
    const peers = 'a2aPeers' in agent ? agent.a2aPeers : [];
    const peerIds = new Set<string>();
    peers.forEach((peer, peerIndex) => {
      if (peerIds.has(peer.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['mastra', 'agents', agentIndex, 'a2aPeers', peerIndex, 'id'],
          message: `duplicate A2A peer id "${peer.id}"`,
        });
      }
      if (agentIds.has(peer.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['mastra', 'agents', agentIndex, 'a2aPeers', peerIndex, 'id'],
          message: `"${peer.id}" already identifies a catalogue agent; declare it as an inline peer or a catalogue agent, not both`,
        });
      }
      peerIds.add(peer.id);
    });

    // Delegation targets exist and never point at the agent itself (FR-015).
    if (!isRemote(agent)) {
      agent.subAgents.forEach((target, targetIndex) => {
        if (!agentIds.has(target)) {
          ctx.addIssue({
            code: 'custom',
            path: ['mastra', 'agents', agentIndex, 'subAgents', targetIndex],
            message: `references unknown agent "${target}"`,
          });
        }
        if (target === agent.id) {
          ctx.addIssue({
            code: 'custom',
            path: ['mastra', 'agents', agentIndex, 'subAgents', targetIndex],
            message: 'an agent cannot delegate to itself',
          });
        }
      });
    }
  });

  // Delegation graph must be acyclic (FR-015).
  collectCycles(agents).forEach(({ index, cycle }) => {
    ctx.addIssue({
      code: 'custom',
      path: ['mastra', 'agents', index, 'subAgents'],
      message: `delegation cycle: ${cycle.join(' -> ')}`,
    });
  });

  // Telegram bindings: one token per position, unique overall (FR-027).
  const tokens = new Map<string, string>();
  const claimToken = (token: string | undefined, path: Array<string | number>, owner: string): void => {
    if (!token) return;
    const previous = tokens.get(token);
    if (previous) {
      ctx.addIssue({
        code: 'custom',
        path,
        message: `a Telegram bot token can only be bound once (already used by ${previous})`,
      });
      return;
    }
    tokens.set(token, owner);
  };
  claimToken(config.gateway.botToken, ['gateway', 'botToken'], 'the default bot');
  agents.forEach((agent, index) => {
    claimToken(agent.telegram?.botToken, ['mastra', 'agents', index, 'telegram', 'botToken'], agent.id);
  });

  // Access-control policy (FR-017…FR-021).
  const roles = config.accessControl?.roles;
  if (roles) {
    for (const [name, grant] of Object.entries(roles)) {
      if (hasMixedWildcard(grant.allowedAgents)) {
        ctx.addIssue({
          code: 'custom',
          path: ['accessControl', 'roles', name, 'allowedAgents'],
          message: 'use "*" alone or list explicit agents, not both',
        });
      }
      if (hasMixedWildcard(grant.allowedMcpServers)) {
        ctx.addIssue({
          code: 'custom',
          path: ['accessControl', 'roles', name, 'allowedMcpServers'],
          message: 'use "*" alone or list explicit servers, not both',
        });
      }
      grant.allowedAgents
        .filter((id) => id !== WILDCARD)
        .forEach((id, index) => {
          if (!agentIds.has(id)) {
            ctx.addIssue({
              code: 'custom',
              path: ['accessControl', 'roles', name, 'allowedAgents', index],
              message: `references unknown agent "${id}"`,
            });
          }
        });
      grant.allowedMcpServers
        .filter((id) => id !== WILDCARD)
        .forEach((id, index) => {
          if (!serverIds.has(id)) {
            ctx.addIssue({
              code: 'custom',
              path: ['accessControl', 'roles', name, 'allowedMcpServers', index],
              message: `references unknown MCP server "${id}"`,
            });
          }
        });
    }

    for (const [userId, entry] of Object.entries(config.accessControl?.users ?? {})) {
      entry.roles.forEach((role, index) => {
        if (!(role in roles)) {
          ctx.addIssue({
            code: 'custom',
            path: ['accessControl', 'users', userId, 'roles', index],
            message: `references unknown role "${role}"`,
          });
        }
      });
    }

    config.gateway.auth?.defaultRoles.forEach((role, index) => {
      if (!(role in roles)) {
        ctx.addIssue({
          code: 'custom',
          path: ['gateway', 'auth', 'defaultRoles', index],
          message: `references unknown role "${role}"`,
        });
      }
    });
  }

  // Legacy per-agent roles must exist once a policy is declared (FR-019).
  if (roles) {
    agents.forEach((agent, index) => {
      agent.allowedRoles.forEach((role, roleIndex) => {
        if (!(role in roles)) {
          ctx.addIssue({
            code: 'custom',
            path: ['mastra', 'agents', index, 'allowedRoles', roleIndex],
            message: `references unknown role "${role}"`,
          });
        }
      });
    });
  }
}

interface CycleReport {
  index: number;
  cycle: string[];
}

/** Depth-first search returning one report per agent that participates in a cycle. */
export function collectCycles(agents: readonly AgentDefinition[]): CycleReport[] {
  const graph = new Map<string, string[]>();
  agents.forEach((agent) => {
    if (!isRemote(agent)) graph.set(agent.id, [...agent.subAgents]);
  });

  const state = new Map<string, 0 | 1 | 2>();
  const reports: CycleReport[] = [];
  const reported = new Set<string>();

  const visit = (id: string, stack: string[]): void => {
    const current = state.get(id) ?? 0;
    if (current === 2) return;
    if (current === 1) {
      const start = stack.indexOf(id);
      const cycle = [...stack.slice(start), id];
      cycle.forEach((member) => {
        if (reported.has(member)) return;
        reported.add(member);
        const index = agents.findIndex((agent) => agent.id === member);
        if (index >= 0) reports.push({ index, cycle });
      });
      return;
    }
    state.set(id, 1);
    for (const next of graph.get(id) ?? []) {
      if (graph.has(next)) visit(next, [...stack, id]);
    }
    state.set(id, 2);
  };

  for (const id of graph.keys()) visit(id, []);
  return reports;
}
