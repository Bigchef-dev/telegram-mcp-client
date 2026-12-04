import { describe, expect, it } from 'vitest';
import { loadSystemConfig } from '../../src/config/loader';
import { writeTempConfig } from './fixtures';

const minimal = `
version: 1
mastra:
  defaultAgent: assistant-general
  agents:
    - id: assistant-general
      name: Assistant
      model: mistral/mistral-small-latest
`;

describe('minimal document', () => {
  it('validates with only required fields and applies defaults', () => {
    const { dir, path } = writeTempConfig(minimal);
    const { config } = loadSystemConfig({ path, repoRoot: dir });
    expect(config.gateway.debounceMs).toBe(400);
    expect(config.mastra.agents[0]?.allowedRoles).toEqual([]);
    const agent = config.mastra.agents[0];
    expect(agent?.type).toBe('mastra-local');
    expect(agent?.type === 'mastra-local' ? agent.a2aPeers : undefined).toEqual([]);
  });
});
