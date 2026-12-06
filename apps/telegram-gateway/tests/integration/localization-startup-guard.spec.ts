import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TranslationService } from '../../src/i18n';

const withDir = (files: Record<string, string>): string => {
  const dir = mkdtempSync(join(tmpdir(), 'ftl-guard-'));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
};

describe('startup guard for translation resources', () => {
  it('fails when the directory has no translation files', async () => {
    const dir = withDir({});
    await expect(TranslationService.create({ defaultLocale: 'en', directory: dir })).rejects.toThrow(
      /No translation files/,
    );
    rmSync(dir, { recursive: true, force: true });
  });

  it('fails when the default locale is not loaded', async () => {
    const dir = withDir({ 'fr.ftl': 'cmd-ping = Pong\n' });
    await expect(TranslationService.create({ defaultLocale: 'en', directory: dir })).rejects.toThrow(
      /not among the loaded/,
    );
    rmSync(dir, { recursive: true, force: true });
  });

  it('fails on malformed Fluent syntax', async () => {
    const dir = withDir({ 'en.ftl': 'bad = { $x \n' });
    await expect(TranslationService.create({ defaultLocale: 'en', directory: dir })).rejects.toThrow();
    rmSync(dir, { recursive: true, force: true });
  });
});
