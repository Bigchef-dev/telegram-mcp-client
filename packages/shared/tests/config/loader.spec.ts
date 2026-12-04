import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { loadSystemConfig } from '../../src/config/loader';
import { SystemConfigError } from '../../src/config/errors';
import { writeTempConfig } from './fixtures';

const minimalYaml = `
version: 1
mastra:
  defaultAgent: assistant-general
  agents:
    - id: assistant-general
      name: Assistant
      model: mistral/mistral-small-latest
`;

describe('loadSystemConfig', () => {
  it('loads and freezes a document', () => {
    const { dir, path } = writeTempConfig(minimalYaml);
    const result = loadSystemConfig({ path, repoRoot: dir });
    expect(result.config.mastra.defaultAgent).toBe('assistant-general');
    expect(result.source.usedDefaults).toBe(false);
    expect(Object.isFrozen(result.config)).toBe(true);
  });

  it('falls back to defaults when no document exists', () => {
    const dir = mkdtempSync(join(tmpdir(), 'system-config-empty-'));
    const result = loadSystemConfig({ repoRoot: dir });
    expect(result.source.usedDefaults).toBe(true);
    expect(result.config.mastra.agents.length).toBeGreaterThan(0);
  });

  it('fails when an explicit path is missing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'system-config-missing-'));
    expect(() => loadSystemConfig({ path: join(dir, 'nope.yaml'), repoRoot: dir })).toThrow(
      SystemConfigError,
    );
  });

  it('rejects a path outside the repository root', () => {
    const { path } = writeTempConfig(minimalYaml);
    const otherRoot = mkdtempSync(join(tmpdir(), 'system-config-root-'));
    expect(() => loadSystemConfig({ path, repoRoot: otherRoot })).toThrow(SystemConfigError);
  });

  it('allows an outside path when explicitly permitted', () => {
    const { path } = writeTempConfig(minimalYaml);
    const otherRoot = mkdtempSync(join(tmpdir(), 'system-config-root2-'));
    const result = loadSystemConfig({
      path,
      repoRoot: otherRoot,
      env: { SYSTEM_CONFIG_ALLOW_OUTSIDE: 'true' },
    });
    expect(result.config.version).toBe(1);
  });

  it('interpolates environment variables', () => {
    const { dir, path } = writeTempConfig(
      `${minimalYaml}\ngateway:\n  ocr:\n    enabled: true\n    provider: tesseract\n    endpoint: \${OCR_ENDPOINT}\n`,
    );
    const result = loadSystemConfig({ path, repoRoot: dir, env: { OCR_ENDPOINT: 'http://ocr:8080' } });
    expect(result.config.gateway.ocr.endpoint).toBe('http://ocr:8080');
    expect(result.source.interpolations).toEqual(['OCR_ENDPOINT']);
  });

  it('fails by variable name when an interpolation is missing', () => {
    const { dir, path } = writeTempConfig(
      `${minimalYaml}\ngateway:\n  ocr:\n    enabled: true\n    provider: tesseract\n    endpoint: \${OCR_ENDPOINT}\n`,
    );
    try {
      loadSystemConfig({ path, repoRoot: dir, env: {} });
      throw new Error('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(SystemConfigError);
      const issues = (error as SystemConfigError).issues;
      expect(issues[0]?.path).toBe('env.OCR_ENDPOINT');
    }
  });
});
