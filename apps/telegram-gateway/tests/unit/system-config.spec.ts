import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../../src/config/env';

const baseEnv = {
  AGUI_ENDPOINT: 'http://127.0.0.1:4111/run',
  REDIS_URL: 'redis://127.0.0.1:6379',
  BOT_TOKEN: '123456:ABCDEF',
  BOT_TOKEN_BIS: '654321:ZYXWVU',
};

const writeConfig = (yaml: string): { dir: string; path: string } => {
  const dir = mkdtempSync(join(tmpdir(), 'gateway-config-'));
  const path = join(dir, 'system.yaml');
  writeFileSync(path, yaml, 'utf8');
  return { dir, path };
};

const minimal = `
version: 1
mastra:
  defaultAgent: assistant-general
  agents:
    - id: assistant-general
      name: Assistant
      model: mistral/mistral-small-latest
      telegram:
        botToken: "\${BOT_TOKEN}"
`;

describe('gateway system configuration', () => {
  it('maps declarative gateway parameters into AppConfig', () => {
    const { dir, path } = writeConfig(
      `${minimal}\ngateway:\n  debounceMs: 123\n  maxHistoryMessages: 5\n  ocr:\n    enabled: false\n`,
    );
    const config = loadConfig({ env: baseEnv, configPath: path, repoRoot: dir });
    expect(config.DEBOUNCE_MS).toBe(123);
    expect(config.HISTORY_DEPTH).toBe(5);
    expect(config.OCR_ENABLED).toBe(false);
    expect(config.SYSTEM_CONFIG.mastra.defaultAgent).toBe('assistant-general');
  });

  it('honours OCR activation and endpoint from the document', () => {
    const { dir, path } = writeConfig(
      `${minimal}\ngateway:\n  ocr:\n    enabled: true\n    provider: tesseract\n    endpoint: \${OCR_ENDPOINT}\n`,
    );
    const config = loadConfig({
      env: { ...baseEnv, OCR_ENDPOINT: 'http://ocr:8080' },
      configPath: path,
      repoRoot: dir,
    });
    expect(config.OCR_ENABLED).toBe(true);
    expect(config.OCR_ENDPOINT).toBe('http://ocr:8080');
  });

  it('resolves one bot per agent declaring a telegram binding', () => {
    const { dir, path } = writeConfig(`
version: 1
mastra:
  defaultAgent: assistant-general
  agents:
    - id: assistant-general
      name: Assistant
      model: mistral/mistral-small-latest
      telegram:
        botToken: "\${BOT_TOKEN}"
    - id: calendar
      name: Calendar
      model: mistral/mistral-medium-latest
      telegram:
        botToken: "\${BOT_TOKEN_BIS}"
    - id: no-bot
      name: No bot
      model: mistral/mistral-small-latest
`);
    const config = loadConfig({ env: baseEnv, configPath: path, repoRoot: dir });
    expect(config.AGENT_BOTS).toEqual([
      { agentId: 'assistant-general', agentName: 'Assistant', botToken: '123456:ABCDEF', dedicated: true },
      { agentId: 'calendar', agentName: 'Calendar', botToken: '654321:ZYXWVU', dedicated: true },
    ]);
  });

  it('refuses to start without any agent bound to a bot', () => {
    const { dir, path } = writeConfig(`
version: 1
mastra:
  defaultAgent: assistant-general
  agents:
    - id: assistant-general
      name: Assistant
      model: mistral/mistral-small-latest
`);
    expect(() => loadConfig({ env: baseEnv, configPath: path, repoRoot: dir })).toThrow(
      /No Telegram bot is configured/,
    );
  });

  it('rejects a bot token written literally in the document', () => {
    const { dir, path } = writeConfig(`
version: 1
mastra:
  defaultAgent: assistant-general
  agents:
    - id: assistant-general
      name: Assistant
      model: mistral/mistral-small-latest
      telegram:
        botToken: "123456:ABCDEF"
`);
    expect(() => loadConfig({ env: baseEnv, configPath: path, repoRoot: dir })).toThrow(
      /must reference an environment variable/,
    );
  });

  it('rejects the same bot token bound to two agents', () => {
    const { dir, path } = writeConfig(`
version: 1
mastra:
  defaultAgent: assistant-general
  agents:
    - id: assistant-general
      name: Assistant
      model: mistral/mistral-small-latest
      telegram:
        botToken: "\${BOT_TOKEN}"
    - id: calendar
      name: Calendar
      model: mistral/mistral-medium-latest
      telegram:
        botToken: "\${BOT_TOKEN}"
`);
    expect(() => loadConfig({ env: baseEnv, configPath: path, repoRoot: dir })).toThrow(
      /Invalid system configuration/,
    );
  });

  it('fails fast on an invalid document', () => {
    const { dir, path } = writeConfig('version: 1\nmastra:\n  defaultAgent: missing\n  agents: []\n');
    expect(() => loadConfig({ env: baseEnv, configPath: path, repoRoot: dir })).toThrow(
      /Invalid system configuration/,
    );
  });
});
