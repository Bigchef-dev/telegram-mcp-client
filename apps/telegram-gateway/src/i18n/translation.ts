import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { I18n } from '@grammyjs/i18n';

/** Variables interpolated into a Fluent message. */
export type TranslationVars = Record<string, string | number>;

/** Translator bound to a single locale. */
export type TranslateFn = (key: string, vars?: TranslationVars) => string;

export interface LocaleResolutionInput {
  /** Explicit `/language` preference, if any. */
  preference?: string | null;
  /** Telegram client language (`ctx.from.language_code`). */
  clientLanguage?: string | null;
}

export interface TranslationServiceOptions {
  /** Locale used when the preferred one is unavailable (from system config). */
  defaultLocale: string;
  /** Absolute path to the directory containing `<locale>.ftl` files. */
  directory: string;
}

/**
 * Fluent translation engine with explicit locale resolution.
 *
 * Uses the official grammY `I18n` engine for loading, base-language matching and
 * per-message fallback to the default bundle, but keeps locale selection explicit
 * so it can be threaded through non-middleware surfaces (renderer, HITL).
 */
/** Cheap structural validation catching truncated/garbled `.ftl` files at startup. */
function validateResources(directory: string): void {
  const files = readdirSync(directory).filter((file) => file.endsWith('.ftl'));
  if (files.length === 0) {
    throw new Error(`No translation files (*.ftl) found in ${directory}`);
  }
  for (const file of files) {
    const source = readFileSync(join(directory, file), 'utf8');
    const body = source
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('#'))
      .join('\n');
    const open = (body.match(/\{/g) ?? []).length;
    const close = (body.match(/\}/g) ?? []).length;
    if (open !== close) {
      throw new Error(`Malformed translation file "${file}": unbalanced placeable braces`);
    }
  }
}

export class TranslationService {
  private constructor(
    private readonly i18n: I18n,
    readonly defaultLocale: string,
  ) {}

  static async create(options: TranslationServiceOptions): Promise<TranslationService> {
    validateResources(options.directory);
    const i18n = new I18n({
      defaultLocale: options.defaultLocale,
      fluentBundleOptions: { useIsolating: false },
    });
    await i18n.loadLocalesDir(options.directory);

    if (i18n.locales.length === 0) {
      throw new Error(`No translation files (*.ftl) found in ${options.directory}`);
    }
    if (!i18n.locales.includes(options.defaultLocale)) {
      throw new Error(
        `Default locale "${options.defaultLocale}" is not among the loaded locales (${i18n.locales.join(', ')})`,
      );
    }
    return new TranslationService(i18n, options.defaultLocale);
  }

  get locales(): readonly string[] {
    return this.i18n.locales;
  }

  hasLocale(locale: string): boolean {
    return this.i18n.locales.includes(locale);
  }

  /**
   * Resolves the active locale: preference → client language (exact then base)
   * → configured default → `en` → first loaded locale.
   */
  resolveLocale(input: LocaleResolutionInput = {}): string {
    const locales = this.i18n.locales;
    const preference = input.preference?.trim();
    if (preference && locales.includes(preference)) return preference;

    const client = input.clientLanguage?.trim();
    if (client) {
      if (locales.includes(client)) return client;
      const base = client.split('-')[0];
      if (base && locales.includes(base)) return base;
    }

    if (locales.includes(this.defaultLocale)) return this.defaultLocale;
    if (locales.includes('en')) return 'en';
    return locales[0] ?? this.defaultLocale;
  }

  t(locale: string, key: string, vars?: TranslationVars): string {
    return this.i18n.t(locale, key, vars);
  }

  /** Returns a translator pre-bound to `locale`. */
  bind(locale: string): TranslateFn {
    return (key, vars) => this.t(locale, key, vars);
  }
}
