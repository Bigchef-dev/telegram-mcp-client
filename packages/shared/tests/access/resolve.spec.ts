import { describe, expect, it } from 'vitest';
import { SystemConfigSchema, type SystemConfig } from '../../src/config/schema';
import { canUseAgent, effectiveServers, exposedHitlTools } from '../../src/access/policy';
import { resolveAccess } from '../../src/access/resolve';

const agents = [
  { id: 'orchestrator', name: 'Orchestrator', model: 'mistral/mistral-medium-latest' },
  {
    id: 'code-assistant',
    type: 'a2a-remote' as const,
    name: 'Dev',
    agentCardUrl: 'https://dev.example/.well-known/agent-card.json',
    verifyKeyEnv: 'DEV_KEY',
  },
  { id: 'infra', name: 'Ops', model: 'mistral/mistral-large-latest', hitlTools: ['telegram_confirm_action'] },
];

const doc = (withPolicy = true): unknown => ({
  version: 1,
  gateway: {
    ...(withPolicy ? { auth: { jwtSecret: 's'.repeat(32), defaultRoles: ['viewer'] } } : {}),
  },
  ...(withPolicy
    ? {
        accessControl: {
          roles: {
            admin: { allowedAgents: ['*'], allowedMcpServers: ['*'] },
            developer: {
              allowedAgents: ['orchestrator', 'code-assistant', 'infra'],
              allowedMcpServers: ['docs'],
            },
            viewer: { allowedAgents: ['orchestrator'], allowedMcpServers: [] },
          },
          users: {
            '111': { username: 'matheo', roles: ['admin'] },
            '222': { roles: ['developer'] },
          },
        },
      }
    : {}),
  mastra: {
    defaultAgent: 'orchestrator',
    mcpServers: [
      { id: 'docs', transport: 'stdio', command: 'node', args: [], env: {} },
      { id: 'docker', transport: 'stdio', command: 'docker', args: [], env: {} },
    ],
    agents: [
      { ...agents[0], mcpServers: ['docs'] },
      agents[1],
      { ...agents[2], allowedRoles: ['admin'], mcpServers: ['docs', 'docker'] },
    ],
  },
});

const config = (withPolicy = true): SystemConfig => SystemConfigSchema.parse(doc(withPolicy));

describe('access resolution', () => {
  it('grants a developer exactly the declared agents and servers', () => {
    const parsed = config();
    const decision = resolveAccess(parsed, '222');
    expect(decision.roles).toEqual(['developer']);
    expect([...decision.allowedAgents].sort()).toEqual(['code-assistant', 'infra', 'orchestrator']);
    expect([...decision.allowedServers]).toEqual(['docs']);
    // `infra` declares allowedRoles: ["admin"], so the developer grant is narrowed away.
    expect(canUseAgent(parsed, decision, 'infra')).toBe(false);
    expect(canUseAgent(parsed, decision, 'orchestrator')).toBe(true);
  });

  it('narrows access with per-agent allowedRoles (intersection)', () => {
    const parsed = config();
    const decision = resolveAccess(parsed, '222');
    expect(canUseAgent(parsed, decision, 'infra')).toBe(false);
    expect(canUseAgent(parsed, resolveAccess(parsed, '111'), 'infra')).toBe(true);
    const viewer = resolveAccess(parsed, '333');
    expect(canUseAgent(parsed, viewer, 'infra')).toBe(false);
    expect(canUseAgent(parsed, viewer, 'orchestrator')).toBe(true);
  });

  it('uses default roles for unmapped users and denies them when empty', () => {
    const parsed = config();
    expect(resolveAccess(parsed, '999').roles).toEqual(['viewer']);
    const noDefaults = SystemConfigSchema.parse({
      ...(doc() as Record<string, unknown>),
      gateway: { auth: { jwtSecret: 's'.repeat(32), defaultRoles: [] } },
    });
    const denied = resolveAccess(noDefaults, '999');
    expect(denied.denied).toBe(true);
    expect(canUseAgent(noDefaults, denied, 'orchestrator')).toBe(false);
  });

  it('keeps legacy behaviour without an access-control section', () => {
    const parsed = config(false);
    const decision = resolveAccess(parsed, 'anyone');
    expect(decision.denied).toBe(false);
    expect(canUseAgent(parsed, decision, 'infra')).toBe(false); // allowedRoles: admin
    expect(canUseAgent(parsed, decision, 'orchestrator')).toBe(true);
  });

  it('intersects agent integrations with role grants', () => {
    const parsed = config();
    const developer = resolveAccess(parsed, '222');
    expect(effectiveServers(parsed, developer, 'infra')).toEqual(['docs']);
    const admin = resolveAccess(parsed, '111');
    expect(effectiveServers(parsed, admin, 'infra')).toEqual(['docs', 'docker']);
  });

  it('exposes only declared interaction tools', () => {
    const parsed = config();
    expect(exposedHitlTools(parsed, 'infra')).toEqual(['telegram_confirm_action']);
    expect(exposedHitlTools(parsed, 'orchestrator')).toEqual([]);
    expect(exposedHitlTools(parsed, 'unknown')).toEqual([]);
  });
});
