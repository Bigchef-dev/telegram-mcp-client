import { describe, expect, it } from 'vitest';
import { SystemConfigError, formatPath } from '../../src/config/errors';
import { loadSystemConfig } from '../../src/config/loader';
import { SystemConfigSchema } from '../../src/config/schema';
import { writeTempConfig } from './fixtures';

const agent = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: id,
  model: 'mistral/mistral-small-latest',
  ...extra,
});

const doc = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  version: 1,
  mastra: {
    defaultAgent: 'orchestrator',
    mcpServers: [{ id: 'docs', transport: 'stdio', command: 'node', args: [], env: {} }],
    agents: [agent('orchestrator'), agent('ops')],
  },
  ...patch,
});

const issues = (value: unknown): string[] => {
  const result = SystemConfigSchema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => formatPath(issue.path));
};

describe('relational validation', () => {
  it('reports the closest branch field for a malformed agent', () => {
    const { dir, path } = writeTempConfig(
      [
        'version: 1',
        'mastra:',
        '  defaultAgent: a',
        '  agents:',
        '    - id: a',
        '      name: A',
        '',
      ].join('\n'),
    );
    try {
      loadSystemConfig({ path, repoRoot: dir, env: {} });
      throw new Error('expected failure');
    } catch (error) {
      expect(error).toBeInstanceOf(SystemConfigError);
      expect((error as SystemConfigError).issues.map((issue) => issue.path)).toContain(
        'mastra.agents[0].model',
      );
    }
  });

  it('rejects an unknown default agent', () => {
    expect(issues(doc({ mastra: { ...(doc().mastra as object), defaultAgent: 'ghost' } }))).toContain(
      'mastra.defaultAgent',
    );
  });

  it('rejects unknown integration references', () => {
    const value = doc({
      mastra: {
        defaultAgent: 'orchestrator',
        mcpServers: [],
        agents: [agent('orchestrator', { mcpServers: ['ghost'] })],
      },
    });
    expect(issues(value)).toContain('mastra.agents[0].mcpServers[0]');
  });

  it('rejects unknown delegation targets, self-delegation and cycles', () => {
    const unknown = doc({
      mastra: {
        defaultAgent: 'orchestrator',
        mcpServers: [],
        agents: [agent('orchestrator', { subAgents: ['ghost'] })],
      },
    });
    expect(issues(unknown)).toContain('mastra.agents[0].subAgents[0]');

    const self = doc({
      mastra: {
        defaultAgent: 'orchestrator',
        mcpServers: [],
        agents: [agent('orchestrator', { subAgents: ['orchestrator'] })],
      },
    });
    expect(issues(self)).toContain('mastra.agents[0].subAgents[0]');

    const cycle = doc({
      mastra: {
        defaultAgent: 'orchestrator',
        mcpServers: [],
        agents: [
          agent('orchestrator', { subAgents: ['ops'] }),
          agent('ops', { subAgents: ['orchestrator'] }),
        ],
      },
    });
    expect(issues(cycle).some((path) => path.endsWith('.subAgents'))).toBe(true);
  });

  it('rejects an inline peer shadowing a catalogue agent', () => {
    const value = doc({
      mastra: {
        defaultAgent: 'orchestrator',
        mcpServers: [],
        agents: [
          agent('orchestrator', {
            a2aPeers: [{ id: 'ops', agentCardUrl: 'https://ops/.well-known/agent-card.json' }],
          }),
          agent('ops'),
        ],
      },
    });
    expect(issues(value)).toContain('mastra.agents[0].a2aPeers[0].id');
  });

  it('rejects duplicate agent ids and duplicate bot tokens', () => {
    expect(
      issues(
        doc({
          mastra: {
            defaultAgent: 'orchestrator',
            mcpServers: [],
            agents: [agent('orchestrator'), agent('orchestrator')],
          },
        }),
      ),
    ).toContain('mastra.agents[1].id');

    const tokens = doc({
      gateway: { botToken: '1:aaa', auth: { jwtSecret: 'x'.repeat(32) } },
      mastra: {
        defaultAgent: 'orchestrator',
        mcpServers: [],
        agents: [agent('orchestrator', { telegram: { botToken: '1:aaa' } })],
      },
    });
    expect(issues(tokens)).toContain('mastra.agents[0].telegram.botToken');
  });

  it('requires auth with access control and validates role references', () => {
    const noAuth = doc({
      accessControl: {
        roles: { admin: { allowedAgents: ['*'], allowedMcpServers: [] } },
      },
    });
    expect(issues(noAuth)).toContain('gateway.auth');

    const badRoles = doc({
      gateway: { auth: { jwtSecret: 'x'.repeat(32), defaultRoles: ['ghost'] } },
      accessControl: {
        roles: { admin: { allowedAgents: ['*'], allowedMcpServers: [] } },
        users: { '123': { roles: ['ghost'] } },
      },
    });
    const paths = issues(badRoles);
    expect(paths).toContain('accessControl.users.123.roles[0]');
    expect(paths).toContain('gateway.auth.defaultRoles[0]');

    const unknownGrant = doc({
      gateway: { auth: { jwtSecret: 'x'.repeat(32) } },
      accessControl: {
        roles: { admin: { allowedAgents: ['ghost'], allowedMcpServers: ['ghost'] } },
      },
    });
    const grantPaths = issues(unknownGrant);
    expect(grantPaths).toContain('accessControl.roles.admin.allowedAgents[0]');
    expect(grantPaths).toContain('accessControl.roles.admin.allowedMcpServers[0]');
  });

  it('rejects a wildcard mixed with explicit ids and digit-less user keys', () => {
    const mixed = doc({
      gateway: { auth: { jwtSecret: 'x'.repeat(32) } },
      accessControl: {
        roles: { admin: { allowedAgents: ['*', 'ops'], allowedMcpServers: [] } },
      },
    });
    expect(issues(mixed)).toContain('accessControl.roles.admin.allowedAgents');

    const badUser = doc({
      gateway: { auth: { jwtSecret: 'x'.repeat(32) } },
      accessControl: {
        roles: { admin: { allowedAgents: ['*'], allowedMcpServers: [] } },
        users: { alice: { roles: ['admin'] } },
      },
    });
    expect(issues(badUser).some((path) => path.startsWith('accessControl.users'))).toBe(true);
  });
});
