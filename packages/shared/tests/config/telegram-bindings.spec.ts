import { describe, expect, it } from 'vitest';
import { loadSystemConfig } from '../../src/config/loader';
import { listAgentBots } from '../../src/config/telegram-bindings';
import { SystemConfigSchema } from '../../src/config/schema';
import { agent, validConfig, writeTempConfig } from './fixtures';

const document = (token: string): string =>
  [
    'version: 1',
    'mastra:',
    '  defaultAgent: assistant',
    '  agents:',
    '    - id: assistant',
    '      name: Assistant',
    '      model: mistral/mistral-small-latest',
    '      telegram:',
    '        botToken: "${' + token + '}"',
    '',
  ].join('\n');

describe('telegram bot bindings', () => {
  it('lists one binding per agent declaring a bot token', () => {
    const doc = validConfig();
    (doc.mastra as Record<string, unknown>).defaultAgent = 'assistant';
    (doc.mastra as Record<string, unknown>).agents = [
      agent({ id: 'assistant', telegram: { botToken: '123:abc' } }),
      agent({ id: 'calendar', telegram: { botToken: '456:def' } }),
      agent({ id: 'silent' }),
    ];
    const parsed = SystemConfigSchema.parse(doc);
    expect(listAgentBots(parsed)).toEqual([
      { agentId: 'assistant', agentName: 'Assistant', botToken: '123:abc', dedicated: true },
      { agentId: 'calendar', agentName: 'Assistant', botToken: '456:def', dedicated: true },
    ]);
  });

  it('rejects a token that is not in "<bot_id>:<secret>" form', () => {
    const doc = validConfig();
    (doc.mastra as Record<string, unknown>).agents = [agent({ telegram: { botToken: 'oops' } })];
    expect(SystemConfigSchema.safeParse(doc).success).toBe(false);
  });

  it('resolves ${VAR} references into the binding', () => {
    const { dir, path } = writeTempConfig(document('CALENDAR_BOT_TOKEN'));
    const config = loadSystemConfig({ path, repoRoot: dir, env: { CALENDAR_BOT_TOKEN: '123:abc' } });
    expect(listAgentBots(config.config)).toEqual([
      { agentId: 'assistant', agentName: 'Assistant', botToken: '123:abc', dedicated: true },
    ]);
  });

  it('rejects a literal token in the document', () => {
    const { dir, path } = writeTempConfig(document('123:abc'));
    expect(() => loadSystemConfig({ path, repoRoot: dir, env: {} })).toThrow(
      /must reference environment variables/,
    );
  });
});
