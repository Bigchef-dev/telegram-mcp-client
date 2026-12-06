import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { TranslationService } from '../../src/i18n';

const localesDir = fileURLToPath(new URL('../../locales', import.meta.url));
const read = (locale: string): string => readFileSync(`${localesDir}/${locale}.ftl`, 'utf8');
const idsOf = (source: string): string[] =>
  [...source.matchAll(/^([a-z][a-z0-9-]*) =/gm)].map((m) => m[1]!).sort();

let svc: TranslationService;
beforeAll(async () => {
  svc = await TranslationService.create({ defaultLocale: 'en', directory: localesDir });
});

describe('translation catalogue invariants', () => {
  it('has no dotted message ids', () => {
    for (const locale of svc.locales) {
      for (const id of idsOf(read(locale))) expect(id).not.toContain('.');
    }
  });

  it('every default key exists in every shipping locale', () => {
    const base = idsOf(read('en'));
    for (const locale of svc.locales) {
      expect(idsOf(read(locale))).toEqual(base);
    }
  });

  it('renders every variable-free English key without leaking a raw key', () => {
    const source = read('en');
    const requiresVars = (id: string): boolean => {
      const lines = source.split('\n');
      const idx = lines.findIndex((line) => line.startsWith(`${id} =`));
      if (idx < 0) return false;
      let block = lines[idx]!;
      for (let i = idx + 1; i < lines.length; i += 1) {
        const line = lines[i]!;
        if (line.trim() === '') break;
        if (!/^\s/.test(line)) break;
        block += `\n${line}`;
      }
      return block.includes('$');
    };
    for (const id of idsOf(source)) {
      if (requiresVars(id)) continue;
      expect(svc.t('en', id)).not.toBe(`{${id}}`);
    }
  });

  it('keeps inline-button labels within 64 bytes', () => {
    for (const locale of ['en', 'fr']) {
      for (const key of ['hitl-approve', 'hitl-reject']) {
        expect(Buffer.byteLength(svc.t(locale, key), 'utf8')).toBeLessThanOrEqual(64);
      }
    }
  });
});
