import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SystemConfigError } from '@shared/config';
import { loadSystemConfig } from '@shared/config';

describe('mastra fail-fast on invalid configuration', () => {
  it('throws SystemConfigError before the server can start', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mastra-fail-'));
    const path = join(dir, 'system.yaml');
    writeFileSync(path, 'version: 1\nmastra:\n  defaultAgent: a\n  agents: []\n');
    expect(() => loadSystemConfig({ path, repoRoot: dir })).toThrow(SystemConfigError);
  });
});
