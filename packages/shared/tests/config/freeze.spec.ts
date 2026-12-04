import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { loadSystemConfig } from '../../src/config/loader';

describe('read-only configuration view', () => {
  it('is deeply frozen and resists mutation', () => {
    const dir = mkdtempSync(join(tmpdir(), 'system-config-freeze-'));
    const { config } = loadSystemConfig({ repoRoot: dir });
    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(config.gateway)).toBe(true);
    const assigned = Reflect.set(config.gateway, 'debounceMs', 1);
    expect(assigned).toBe(false);
    expect(config.gateway.debounceMs).not.toBe(1);
  });
});
