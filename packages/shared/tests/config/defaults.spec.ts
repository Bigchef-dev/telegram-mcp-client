import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { loadSystemConfig } from '../../src/config/loader';
import { DEFAULT_DEBOUNCE_MS, DEFAULT_MAX_HISTORY_MESSAGES } from '../../src/config/defaults';

describe('documented defaults', () => {
  it('applies defaults when optional settings are omitted', () => {
    const dir = mkdtempSync(join(tmpdir(), 'system-config-defaults-'));
    const result = loadSystemConfig({ repoRoot: dir });
    expect(result.config.gateway.debounceMs).toBe(DEFAULT_DEBOUNCE_MS);
    expect(result.config.gateway.maxHistoryMessages).toBe(DEFAULT_MAX_HISTORY_MESSAGES);
    expect(result.config.gateway.ocr.enabled).toBe(false);
  });
});
