import { describe, expect, it } from 'vitest';
import { SystemConfigSchema } from '../../src/config/schema';

const base = (agentOverrides: Record<string, unknown>): unknown => ({
  version: 1,
  mastra: {
    defaultAgent: 'agent',
    mcpServers: [],
    agents: [
      {
        id: 'agent',
        name: 'Agent',
        model: 'mistral/mistral-small-latest',
        ...agentOverrides,
      },
    ],
  },
});

const remote = (overrides: Record<string, unknown> = {}): unknown => ({
  version: 1,
  mastra: {
    defaultAgent: 'remote',
    mcpServers: [],
    agents: [
      {
        id: 'remote',
        type: 'a2a-remote',
        name: 'Remote',
        agentCardUrl: 'https://remote/.well-known/agent-card.json',
        verifyKeyEnv: 'REMOTE_KEY',
        ...overrides,
      },
    ],
  },
});

describe('agent types', () => {
  it('defaults to a local agent', () => {
    const parsed = SystemConfigSchema.parse(base({}));
    const agent = parsed.mastra.agents[0];
    expect(agent?.type).toBe('mastra-local');
    if (agent?.type !== 'mastra-local') throw new Error('expected a local agent');
    expect(agent.hitlTools).toEqual([]);
    expect(agent.subAgents).toEqual([]);
  });

  it('requires the remote fields', () => {
    expect(SystemConfigSchema.safeParse(remote({ verifyKeyEnv: undefined })).success).toBe(false);
    expect(SystemConfigSchema.safeParse(remote({ agentCardUrl: undefined })).success).toBe(false);
    expect(SystemConfigSchema.safeParse(remote({ timeoutMs: 10 })).success).toBe(false);
  });

  it('rejects contradictory declarations', () => {
    expect(SystemConfigSchema.safeParse(remote({ model: 'mistral/x' })).success).toBe(false);
    expect(SystemConfigSchema.safeParse(remote({ instructions: 'do things' })).success).toBe(false);
    expect(SystemConfigSchema.safeParse(remote({ mcpServers: [] })).success).toBe(false);
    expect(SystemConfigSchema.safeParse(base({ type: 'a2a-remote' })).success).toBe(false);
    expect(
      SystemConfigSchema.safeParse(
        base({ agentCardUrl: 'https://x/.well-known/agent-card.json', verifyKeyEnv: 'KEY' }),
      ).success,
    ).toBe(false);
  });

  it('accepts a dedicated bot on a remote agent', () => {
    expect(
      SystemConfigSchema.safeParse(remote({ telegram: { botToken: '123:abc' } })).success,
    ).toBe(true);
  });

  it('accepts only catalogue interaction tools', () => {
    expect(SystemConfigSchema.safeParse(base({ hitlTools: ['telegram_confirm_action'] })).success).toBe(
      true,
    );
    expect(SystemConfigSchema.safeParse(base({ hitlTools: ['telegram_confirm_acton'] })).success).toBe(
      false,
    );
  });
});
