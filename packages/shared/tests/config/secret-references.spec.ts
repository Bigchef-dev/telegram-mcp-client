import { describe, expect, it } from 'vitest';
import { SystemConfigError } from '../../src/config/errors';
import { assertSecretReferences } from '../../src/config/secret-references';
import { loadSystemConfig } from '../../src/config/loader';
import { writeTempConfig } from './fixtures';

const source = { path: 'test', usedDefaults: false, interpolations: [] };

const expectIssues = (raw: unknown, paths: string[]): void => {
  try {
    assertSecretReferences(raw, source);
    throw new Error('expected a SystemConfigError');
  } catch (error) {
    expect(error).toBeInstanceOf(SystemConfigError);
    expect((error as SystemConfigError).issues.map((issue) => issue.path)).toEqual(paths);
  }
};

describe('secret references', () => {
  it('accepts ${VAR} references', () => {
    expect(() =>
      assertSecretReferences(
        {
          gateway: { botToken: '${DEFAULT_BOT}', auth: { jwtSecret: '${SIGNING}' } },
          mastra: { agents: [{ id: 'a', telegram: { botToken: '${AGENT_BOT}' } }] },
        },
        source,
      ),
    ).not.toThrow();
  });

  it('rejects literal values in every secret slot', () => {
    expectIssues(
      {
        gateway: { botToken: '123:literal', auth: { jwtSecret: 'plain-secret' } },
        mastra: { agents: [{ id: 'a', telegram: { botToken: '456:literal' } }] },
      },
      ['gateway.botToken', 'gateway.auth.jwtSecret', 'mastra.agents.a.telegram.botToken'],
    );
  });

  it('rejects a literal token through the loader without echoing it', () => {
    const { dir, path } = writeTempConfig(
      [
        'version: 1',
        'gateway:',
        '  botToken: "123:supersecret"',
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
      const message = (error as Error).message;
      expect(message).toMatch(/must reference environment variables/);
      expect(message).not.toContain('supersecret');
    }
  });
});
