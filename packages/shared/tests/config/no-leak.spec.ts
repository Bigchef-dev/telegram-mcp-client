import { describe, expect, it } from 'vitest';
import { SystemConfigError, formatConfigError } from '../../src/config/errors';
import { loadSystemConfig } from '../../src/config/loader';
import { writeTempConfig } from './fixtures';

const SECRET = 'sk-abcdefghijklmnopqrstuvwx';

describe('no secret leak', () => {
  it('rejects secret-shaped text without echoing the value', () => {
    const { dir, path } = writeTempConfig(
      [
        'version: 1',
        'mastra:',
        '  defaultAgent: a',
        '  agents:',
        '    - id: a',
        '      name: A',
        `      model: mistral/mistral-small-latest`,
        `      instructions: "use ${SECRET} to call the API"`,
        '',
      ].join('\n'),
    );
    try {
      loadSystemConfig({ path, repoRoot: dir, env: {} });
      throw new Error('expected failure');
    } catch (error) {
      const formatted = formatConfigError(error as SystemConfigError);
      expect(formatted).toContain('instructions');
      expect(formatted).not.toContain(SECRET);
    }
  });

  it('reports missing variables by name only', () => {
    const { dir, path } = writeTempConfig(
      [
        'version: 1',
        'gateway:',
        '  botToken: "${MISSING_BOT_TOKEN}"',
        'mastra:',
        '  defaultAgent: a',
        '  agents:',
        '    - id: a',
        '      name: A',
        '      model: mistral/mistral-small-latest',
        '',
      ].join('\n'),
    );
    try {
      loadSystemConfig({ path, repoRoot: dir, env: {} });
      throw new Error('expected failure');
    } catch (error) {
      expect(formatConfigError(error as SystemConfigError)).toContain('MISSING_BOT_TOKEN');
    }
  });
});
