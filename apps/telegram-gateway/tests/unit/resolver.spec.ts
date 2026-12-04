import { describe, expect, it } from 'vitest';
import { SystemConfigSchema, type SystemConfig } from '@shared/config';
import { AccessDeniedError, AgentSelectionRequiredError } from '@shared/access';
import { verifyToken } from '@shared/auth/token';
import { ConfigAgentTargetResolver } from '../../src/auth/resolver';
import type { AppConfig } from '../../src/config/env';
import type { AgentSelectionStore } from '../../src/session/agent-selection-store';

const document = (defaultRoles: string[] = ['viewer']): SystemConfig =>
  SystemConfigSchema.parse({
    version: 1,
    gateway: { auth: { jwtSecret: 's'.repeat(40), jwtTtlSeconds: 300, defaultRoles } },
    accessControl: {
      roles: {
        admin: { allowedAgents: ['*'], allowedMcpServers: [] },
        developer: { allowedAgents: ['developer-agent'], allowedMcpServers: [] },
        viewer: { allowedAgents: ['reader'], allowedMcpServers: [] },
      },
      users: {
        '111': { roles: ['admin'] },
        '222': { roles: ['developer'] },
      },
    },
    mastra: {
      defaultAgent: 'reader',
      mcpServers: [],
      agents: [
        { id: 'reader', name: 'Reader', model: 'mistral/mistral-small-latest' },
        { id: 'developer-agent', name: 'Dev', model: 'mistral/mistral-small-latest' },
      ],
    },
  });

const appConfig = (config: SystemConfig): AppConfig =>
  ({ AGUI_ENDPOINT: 'http://agent/run', SYSTEM_CONFIG: config }) as unknown as AppConfig;

class MemorySelection implements AgentSelectionStore {
  constructor(private readonly agentId: string | null = null) {}
  async get(): Promise<string | null> {
    return this.agentId;
  }
  async set(): Promise<void> {}
  async clear(): Promise<void> {}
}

describe('agent target resolver', () => {
  it('denies an identity with no role', async () => {
    const config = document([]);
    const resolver = new ConfigAgentTargetResolver({ config: appConfig(config), selection: new MemorySelection() });
    await expect(resolver.resolve({ threadId: '1:999', userId: '999' })).rejects.toBeInstanceOf(
      AccessDeniedError,
    );
  });

  it('uses the platform default when permitted', async () => {
    const config = document();
    const resolver = new ConfigAgentTargetResolver({ config: appConfig(config), selection: new MemorySelection() });
    const target = await resolver.resolve({ threadId: '1:999', userId: '999' });
    expect(target.agentId).toBe('reader');
    const token = target.headers?.Authorization?.replace(/^Bearer\s+/, '');
    expect(token).toBeDefined();
    const claims = await verifyToken(token!, 's'.repeat(40));
    expect(claims.sub).toBe('999');
    expect(claims.roles).toEqual(['viewer']);
  });

  it('offers a selection when the default is not permitted', async () => {
    const config = document([]);
    const custom = SystemConfigSchema.parse({
      ...(config as unknown as Record<string, unknown>),
      gateway: { auth: { jwtSecret: 's'.repeat(40), defaultRoles: [] } },
      accessControl: {
        roles: {
          developer: { allowedAgents: ['developer-agent'], allowedMcpServers: [] },
        },
        users: { '222': { roles: ['developer'] } },
      },
    });
    const resolver = new ConfigAgentTargetResolver({
      config: appConfig(custom),
      selection: new MemorySelection(),
    });
    await expect(resolver.resolve({ threadId: '1:222', userId: '222' })).rejects.toBeInstanceOf(
      AgentSelectionRequiredError,
    );
  });

  it('honours the stored selection and the dedicated bot lock', async () => {
    const config = document();
    const selected = new ConfigAgentTargetResolver({
      config: appConfig(config),
      selection: new MemorySelection('developer-agent'),
    });
    await expect(selected.resolve({ threadId: '1:222', userId: '222' })).resolves.toMatchObject({
      agentId: 'developer-agent',
    });

    const dedicated = new ConfigAgentTargetResolver({
      config: appConfig(config),
      selection: new MemorySelection(),
      fixedAgentId: 'reader',
    });
    await expect(dedicated.resolve({ threadId: '1:222', userId: '222' })).rejects.toBeInstanceOf(
      AccessDeniedError,
    );
  });
});
