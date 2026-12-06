import { beforeAll, describe, expect, it } from 'vitest';
import { TranslationService } from '../../src/i18n';
import { testConfig } from '../helpers';

let svc: TranslationService;

beforeAll(async () => {
  svc = await TranslationService.create({
    defaultLocale: 'en',
    directory: testConfig('http://x').LOCALES_DIR,
  });
});

describe('TranslationService locale resolution', () => {
  it('loads the shipped locales', () => {
    expect(svc.locales).toEqual(expect.arrayContaining(['en', 'fr']));
    expect(svc.defaultLocale).toBe('en');
  });

  it('resolves exact and base client languages', () => {
    expect(svc.resolveLocale({ clientLanguage: 'fr' })).toBe('fr');
    expect(svc.resolveLocale({ clientLanguage: 'fr-FR' })).toBe('fr');
    expect(svc.resolveLocale({ clientLanguage: 'en-GB' })).toBe('en');
  });

  it('gives the explicit preference precedence over the client language', () => {
    expect(svc.resolveLocale({ preference: 'fr', clientLanguage: 'en' })).toBe('fr');
  });

  it('falls back to the default for unsupported or missing languages', () => {
    expect(svc.resolveLocale({ clientLanguage: 'de' })).toBe('en');
    expect(svc.resolveLocale({ clientLanguage: 'br' })).toBe('en');
    expect(svc.resolveLocale({ clientLanguage: undefined })).toBe('en');
  });

  it('ignores an unregistered preference and falls through', () => {
    expect(svc.resolveLocale({ preference: 'zz', clientLanguage: 'fr' })).toBe('fr');
  });

  it('translates and binds a locale', () => {
    expect(svc.t('fr', 'run-in-progress')).toContain('déjà en cours');
    expect(svc.bind('en')('cmd-ping')).toBe('🏓 Pong!');
  });
});
