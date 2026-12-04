import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const example = readFileSync(
  resolve(process.cwd(), 'specs/003-declarative-system-config/contracts/system-config.example.yaml'),
  'utf8',
);

describe('secret scan', () => {
  it('contains no secret values, only placeholders', () => {
    expect(example).not.toMatch(/Bearer\s+(?!\$\{)/);
    expect(example).not.toMatch(/sk-[A-Za-z0-9]{16,}/);
    expect(example).not.toMatch(/eyJ[\w-]+\.[\w-]+\.[\w-]+/);
    expect(example).toContain('${OCR_ENDPOINT}');
  });
});
