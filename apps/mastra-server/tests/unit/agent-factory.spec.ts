import { describe, expect, it, vi } from 'vitest';
import type { Memory } from '@mastra/memory';
import type { SystemConfig } from '@shared/config';
import {
  createAgentFromDefinition,
  delegationToolId,
  findAgentDefinition,
  parseModel,
  resolveAgentDefinition,
} from '../../src/agents/factory';

const local = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: 'mastra-local' as const,
  name: id,
  model: 'mistral/mistral-small-latest',
  allowedRoles: [],
  mcpServers: [],
  a2aPeers: [],
  subAgents: [],
  hitlTools: [],
  ...extra,
});

const config = {
  version: 1,
  gateway: {
    debounceMs: 400,
    maxHistoryMessages: 20,
    timezone: 'Europe/Paris',
    hitlTtlSeconds: 3600,
    ocr: { enabled: false, languages: ['eng', 'fra'] },
  },
  mastra: {
    defaultAgent: 'assistant-general',
    mcpServers: [],
    agents: [
      local('assistant-general', { name: 'Assistant' }),
      local('agent-ops', { name: 'Ops', model: 'mistral/mistral-large-latest', allowedRoles: ['admin'] }),
      local('agent-caldav', { name: 'Caldav', allowedRoles: ['admin'], mcpServers: ['caldav-mcp'] }),
      {
        id: 'remote-agent',
        type: 'a2a-remote' as const,
        name: 'Remote',
        agentCardUrl: 'http://remote/.well-known/agent-card.json',
        verifyKeyEnv: 'REMOTE_PUBKEY',
        timeoutMs: 30000,
        propagateUserJwt: false,
        allowedRoles: [],
        authStrategy: 'service' as const,
      },
    ],
  },
} as unknown as SystemConfig;

describe('agent factory', () => {
  it('resolves only declared agents', () => {
    expect(findAgentDefinition(config, 'agent-ops')?.name).toBe('Ops');
    expect(findAgentDefinition(config, 'undeclared')).toBeNull();
  });

  it('resolves the default agent or an explicit declared id', () => {
    expect(resolveAgentDefinition(config)?.id).toBe('assistant-general');
    expect(resolveAgentDefinition(config, 'agent-ops')?.id).toBe('agent-ops');
    expect(resolveAgentDefinition(config, 'nope')).toBeNull();
  });

  it('parses model providers and rejects unsupported ones', () => {
    expect(parseModel('mistral/mistral-small-latest')).toEqual({
      provider: 'mistral',
      modelId: 'mistral-small-latest',
    });
    expect(parseModel('mistral-small-latest')).toEqual({
      provider: 'mistral',
      modelId: 'mistral-small-latest',
    });
    expect(() =>
      createAgentFromDefinition(local('x', { model: 'openai/gpt-4o-mini' }), {
        memory: {} as unknown as Memory,
        traceId: 't',
        threadId: '1:2',
      }),
    ).toThrow(/Unsupported model provider/);
  });

  it('builds an agent from its definition', () => {
    const agent = createAgentFromDefinition(local('assistant-general', { name: 'Assistant' }), {
      memory: {} as unknown as Memory,
      traceId: 't1',
      threadId: '1:2',
    });
    expect(agent.name).toBe('Assistant');
  });

  it('attaches only the MCP tools of allowed servers', () => {
    const agent = createAgentFromDefinition(local('a', { mcpServers: ['docs'] }), {
      memory: {} as unknown as Memory,
      traceId: 't1',
      threadId: '1:2',
      allowedServers: ['docs'],
      mcpTools: {
        docs_search: { description: 'search' },
        other_call: { description: 'other' },
      },
    });
    expect(Object.keys(agent.tools)).toEqual(expect.arrayContaining(['docs_search']));
    expect(Object.keys(agent.tools)).not.toContain('telegram_outbound');
    expect(Object.keys(agent.tools)).not.toContain('telegram_send_poll');
    expect(agent.tools).not.toHaveProperty('other_call');
  });

  it('attaches only declared interaction tools', () => {
    const requestConfirm = vi.fn(async () => true);
    const requestSelect = vi.fn(async () => 'a');
    const withoutTools = createAgentFromDefinition(local('a'), {
      memory: {} as unknown as Memory,
      traceId: 't',
      threadId: '1:2',
      hitl: { requestConfirm, requestSelect },
    });
    expect(withoutTools.tools).not.toHaveProperty('telegram_confirm_action');

    const withTools = createAgentFromDefinition(
      local('b', { hitlTools: ['telegram_confirm_action', 'telegram_select_option'] }),
      {
        memory: {} as unknown as Memory,
        traceId: 't',
        threadId: '1:2',
        hitl: { requestConfirm, requestSelect },
      },
    );
    expect(withTools.tools).toHaveProperty('telegram_confirm_action');
    expect(withTools.tools).toHaveProperty('telegram_select_option');
  });

  it('refuses to build a remote agent locally', () => {
    const remote = config.mastra.agents.find((agent) => agent.id === 'remote-agent');
    expect(remote?.type).toBe('a2a-remote');
    expect(() =>
      createAgentFromDefinition(remote as never, {
        memory: {} as unknown as Memory,
        traceId: 't',
        threadId: '1:2',
      }),
    ).toThrow(/remote/i);
  });

  it('sanitises delegation tool ids', () => {
    expect(delegationToolId('agent-reseau')).toBe('a2a_agent-reseau');
    expect(delegationToolId('Agent.Reseau')).toBe('a2a_agent_reseau');
  });
});
