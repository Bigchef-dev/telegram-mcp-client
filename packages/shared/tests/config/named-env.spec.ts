import { describe, expect, it } from 'vitest';
import { collectVerifyKeyNames, resolveNamedEnv } from '../../src/config/interpolate-env';
import { SystemConfigError } from '../../src/config/errors';
import { loadSystemConfig } from '../../src/config/loader';
import { writeTempConfig } from './fixtures';

describe('named environment resolution', () => {
  it('resolves names and reports missing ones without values', () => {
    const result = resolveNamedEnv(['A', 'B'], { A: 'value-a' });
    expect(result.values).toEqual({ A: 'value-a' });
    expect(result.missing).toEqual(['B']);
  });

  it('collects verifyKeyEnv from catalogue agents and inline peers', () => {
    const names = collectVerifyKeyNames({
      mastra: {
        agents: [
          { id: 'r', verifyKeyEnv: 'REMOTE_KEY' },
          { id: 'l', a2aPeers: [{ id: 'p', verifyKeyEnv: 'PEER_KEY' }, { id: 'q' }] },
        ],
      },
    });
    expect(names.sort()).toEqual(['PEER_KEY', 'REMOTE_KEY']);
  });

  it('fails startup when a referenced verification key is missing', () => {
    const { dir, path } = writeTempConfig(
      [
        'version: 1',
        'mastra:',
        '  defaultAgent: remote',
        '  agents:',
        '    - id: remote',
        '      type: a2a-remote',
        '      name: Remote',
        '      agentCardUrl: https://remote/.well-known/agent-card.json',
        '      verifyKeyEnv: REMOTE_KEY',
        '',
      ].join('\n'),
    );
    try {
      loadSystemConfig({ path, repoRoot: dir, env: {} });
      throw new Error('expected failure');
    } catch (error) {
      expect(error).toBeInstanceOf(SystemConfigError);
      expect((error as SystemConfigError).issues.map((issue) => issue.path)).toContain('env.REMOTE_KEY');
    }
  });
});
