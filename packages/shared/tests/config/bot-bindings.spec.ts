import { describe, expect, it } from 'vitest';
import { listBots } from '../../src/config/telegram-bindings';
import { SystemConfigSchema } from '../../src/config/schema';

const doc = (gateway: Record<string, unknown>, agents: Array<Record<string, unknown>>): unknown => ({
  version: 1,
  gateway,
  mastra: {
    defaultAgent: 'a',
    mcpServers: [],
    agents,
  },
});

const local = (id: string, botToken?: string) => ({
  id,
  name: id,
  model: 'mistral/mistral-small-latest',
  ...(botToken ? { telegram: { botToken } } : {}),
});

describe('bot bindings', () => {
  it('exposes a default bot with no dedicated binding', () => {
    const config = SystemConfigSchema.parse(doc({ botToken: '1:default' }, [local('a')]));
    const bindings = listBots(config);
    expect(bindings.default).toMatchObject({ botToken: '1:default', agentId: null, dedicated: false });
    expect(bindings.dedicated).toEqual([]);
  });

  it('keeps dedicated bots and the shared default together', () => {
    const config = SystemConfigSchema.parse(
      doc({ botToken: '1:default' }, [local('a', '2:dedicated'), local('b')]),
    );
    const bindings = listBots(config);
    expect(bindings.default?.botToken).toBe('1:default');
    expect(bindings.dedicated).toEqual([
      { agentId: 'a', agentName: 'a', botToken: '2:dedicated', dedicated: true },
    ]);
  });

  it('supports dedicated bots only (feature-003 layout)', () => {
    const config = SystemConfigSchema.parse(doc({}, [local('a', '2:dedicated')]));
    const bindings = listBots(config);
    expect(bindings.default).toBeNull();
    expect(bindings.dedicated).toHaveLength(1);
  });

  it('rejects a token bound twice', () => {
    const result = SystemConfigSchema.safeParse(
      doc({ botToken: '1:shared' }, [local('a', '1:shared')]),
    );
    expect(result.success).toBe(false);
  });
});
