import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { loadSystemConfig } from '../../src/config/loader';

describe('shared validated view', () => {
  it('returns identical values for both consumers', () => {
    const dir = mkdtempSync(join(tmpdir(), 'system-config-view-'));
    const a = loadSystemConfig({ repoRoot: dir });
    const b = loadSystemConfig({ repoRoot: dir });
    expect(a.config).toEqual(b.config);
    expect(a.source).toEqual(b.source);
  });
});
