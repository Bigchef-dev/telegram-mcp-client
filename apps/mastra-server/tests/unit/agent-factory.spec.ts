import { describe, expect, it } from 'vitest';
import type { Memory } from '@mastra/memory';
import type { SystemConfig } from '@shared/config';
import {
  createAgentFromDefinition,
  findAgentDefinition,
  parseModel,
  resolveAgentDefinition,
} from '../../src/agents/factory';

const config = {
  version: 1,
  gateway: { debounceMs: 400, maxHistoryMessages: 20, ocr: { enabled: false, languages: ['eng', 'fra'] } },
  mastra: {
    defaultAgent: 'assistant-general',
    agents: [
      { id: 'assistant-general', name: 'Assistant', model: 'mistral/mistral-small-latest', allowedRoles: [], mcpServers: [], a2aPeers: [] },
      { id: 'agent-ops', name: 'Ops', model: 'mistral/mistral-large-latest', allowedRoles: ['admin'], mcpServers: [], a2aPeers: [] },
    ],
  },
} as SystemConfig;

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
    const unsupported = {
      ...config.mastra.agents[0]!,
      model: 'openai/gpt-4o-mini',
    };
    expect(() =>
      createAgentFromDefinition(unsupported, {
        memory: {} as unknown as Memory,
        traceId: 't',
        threadId: '1:2',
      }),
    ).toThrow(/Unsupported model provider/);
  });

  it('builds an agent from its definition', () => {
    const memory = {} as unknown as Memory;
    const agent = createAgentFromDefinition(config.mastra.agents[0]!, {
      memory,
      traceId: 't1',
      threadId: '1:2',
    });
    expect(agent.name).toBe('Assistant');
  });
});
