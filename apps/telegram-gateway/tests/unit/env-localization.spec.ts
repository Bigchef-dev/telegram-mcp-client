import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config/env';

describe('gateway localization config', () => {
  it('maps gateway.language.defaultLocale and resolves an absolute locales dir', () => {
    const dir = mkdtempSync(join(tmpdir(), 'env-locale-'));
    const path = join(dir, 'system.yaml');
    writeFileSync(
      path,
      [
        'version: 1',
        'gateway:',
        '  botToken: "${TELEGRAM_BOT_TOKEN}"',
        '  language:',
        '    defaultLocale: fr',
        'mastra:',
        '  defaultAgent: a',
        '  agents:',
        '    - id: a',
        '      name: A',
        '      model: mistral/mistral-small-latest',
        '',
      ].join('\n'),
    );

    const config = loadConfig({
      env: {
        AGUI_ENDPOINT: 'http://127.0.0.1:4111/run',
        REDIS_URL: 'redis://x',
        TELEGRAM_BOT_TOKEN: '123456:abcdef',
      },
      configPath: path,
      repoRoot: dir,
    });

    expect(config.DEFAULT_LOCALE).toBe('fr');
    expect(config.LOCALES_DIR.endsWith('locales')).toBe(true);
    rmSync(dir, { recursive: true, force: true });
  });
});
