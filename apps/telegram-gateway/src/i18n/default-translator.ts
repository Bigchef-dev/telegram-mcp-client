import { fileURLToPath } from 'node:url';
import { I18n } from '@grammyjs/i18n';
import type { TranslateFn, TranslationVars } from './translation';

let cached: TranslateFn | undefined;

/**
 * Synchronous English translator loaded from the shipped catalogue.
 * Used only as a fallback when a surface did not receive an explicit translator
 * (e.g. isolated unit tests); production paths always inject the resolved locale.
 */
export function getDefaultTranslator(): TranslateFn {
  if (!cached) {
    const i18n = new I18n({
      defaultLocale: 'en',
      fluentBundleOptions: { useIsolating: false },
    });
    i18n.loadLocalesDirSync(fileURLToPath(new URL('../../locales', import.meta.url)));
    cached = (key: string, vars?: TranslationVars) => i18n.t('en', key, vars);
  }
  return cached;
}
