import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../../src/config/env';

describe('gateway fail-fast on invalid configuration', () => {
  it('refuses to build the config when the document is invalid', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gateway-fail-'));
    const path = join(dir, 'system.yaml');
    writeFileSync(path, 'version: 1\ngateway:\n  debounceMs: nope\nmastra:\n  defaultAgent: a\n  agents: []\n');

    expect(() =>
      loadConfig({
        env: {
          TELEGRAM_BOT_TOKEN: '123456:ABCDEF',
          AGUI_ENDPOINT: 'http://127.0.0.1:4111/run',
          AGENT_ID: 'a',
          AGENT_NAME: 'A',
          REDIS_URL: 'redis://x',
        },
        configPath: path,
        repoRoot: dir,
      }),
    ).toThrow(/Invalid system configuration/);
  });
});
