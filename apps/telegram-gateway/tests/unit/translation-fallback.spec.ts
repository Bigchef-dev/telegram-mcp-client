import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { I18n } from '@grammyjs/i18n';
import { afterAll, describe, expect, it } from 'vitest';
import { TranslationService } from '../../src/i18n';

const dir = mkdtempSync(join(tmpdir(), 'ftl-fallback-'));
writeFileSync(join(dir, 'en.ftl'), 'only-en = English only\nplural = { $count ->\n    [one] one item\n   *[other] { $count } items\n  }\n');
writeFileSync(join(dir, 'xx.ftl'), 'only-xx = XX only\n');

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('per-entry fallback and variants', () => {
  it('falls back per key to the default locale', async () => {
    const svc = await TranslationService.create({ defaultLocale: 'en', directory: dir });
    expect(svc.t('xx', 'only-xx')).toBe('XX only');
    expect(svc.t('xx', 'only-en')).toBe('English only');
  });

  it('renders correct plural forms', async () => {
    const svc = await TranslationService.create({ defaultLocale: 'en', directory: dir });
    expect(svc.t('en', 'plural', { count: 1 })).toBe('one item');
    expect(svc.t('en', 'plural', { count: 5 })).toBe('5 items');
  });

  it('supports gender selection', () => {
    const i18n = new I18n({ defaultLocale: 'en', fluentBundleOptions: { useIsolating: false } });
    i18n.loadLocaleSync('en', {
      source: 'ack = { $gender ->\n    [masculine] He agreed\n    [feminine] She agreed\n   *[other] They agreed\n  }\n',
    });
    expect(i18n.t('en', 'ack', { gender: 'feminine' })).toBe('She agreed');
    expect(i18n.t('en', 'ack', { gender: 'neuter' })).toBe('They agreed');
  });
});
