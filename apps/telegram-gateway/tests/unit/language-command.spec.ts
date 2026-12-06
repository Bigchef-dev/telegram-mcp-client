import { beforeAll, describe, expect, it } from 'vitest';
import { TranslationService } from '../../src/i18n';
import { createLanguageCommand } from '../../src/commands/language';
import type { CommandContext } from '../../src/commands/types';
import { MemUserPreferenceStore, testConfig } from '../helpers';

let svc: TranslationService;
beforeAll(async () => {
  svc = await TranslationService.create({ defaultLocale: 'en', directory: testConfig('http://x').LOCALES_DIR });
});

const ctxFor = (locale: string, args: string[], replies: string[]): CommandContext => ({
  chatId: '1',
  userId: '7',
  args,
  locale,
  t: svc.bind(locale),
  reply: async (text) => {
    replies.push(text);
  },
  sendJsonFile: async () => undefined,
});

describe('/language', () => {
  it('lists available locales and the current one', async () => {
    const replies: string[] = [];
    await createLanguageCommand({ translation: svc, preferences: new MemUserPreferenceStore() })(
      ctxFor('en', [], replies),
    );
    expect(replies[0]).toContain('en, fr');
    expect(replies[0]).toContain('en');
  });

  it('persists and confirms in the new locale', async () => {
    const prefs = new MemUserPreferenceStore();
    const replies: string[] = [];
    await createLanguageCommand({ translation: svc, preferences: prefs })(ctxFor('en', ['fr'], replies));
    expect(await prefs.getLanguage('7')).toBe('fr');
    expect(replies[0]).toBe(svc.bind('fr')('language-set', { locale: 'fr' }));
  });

  it('refuses an unknown locale without changing the preference', async () => {
    const prefs = new MemUserPreferenceStore();
    const replies: string[] = [];
    await createLanguageCommand({ translation: svc, preferences: prefs })(ctxFor('en', ['zz'], replies));
    expect(await prefs.getLanguage('7')).toBeNull();
    expect(replies[0]).toContain('Unknown language');
  });

  it('reports a save failure', async () => {
    const failing = {
      getVerbose: async () => false,
      setVerbose: async () => undefined,
      getLanguage: async () => null,
      setLanguage: async () => {
        throw new Error('down');
      },
    };
    const replies: string[] = [];
    await createLanguageCommand({ translation: svc, preferences: failing })(
      ctxFor('en', ['fr'], replies),
    );
    expect(replies[0]).toBe(svc.t('en', 'language-save-failed'));
  });
});
