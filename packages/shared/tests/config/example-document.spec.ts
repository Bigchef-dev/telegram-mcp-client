import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { loadSystemConfig } from '../../src/config/loader';

const examplePath = resolve(
  process.cwd(),
  'specs/003-declarative-system-config/contracts/system-config.example.yaml',
);

describe('canonical example document', () => {
  it('validates and loads', () => {
    const result = loadSystemConfig({
      path: examplePath,
      repoRoot: process.cwd(),
      env: { OCR_ENDPOINT: 'http://ocr-service:8080/ocr' },
    });
    expect(result.config.version).toBe(1);
    expect(result.config.mastra.agents.map((a) => a.id)).toContain('agent-ops');
    expect(result.config.gateway.ocr.endpoint).toBe('http://ocr-service:8080/ocr');
  });
});
