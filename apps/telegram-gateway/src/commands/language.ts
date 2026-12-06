import type { UserPreferenceStore } from '@shared/ports/user-preference-store';
import type { TranslationService } from '../i18n';
import type { CommandHandler } from './types';

export interface LanguageCommandDeps {
  translation: TranslationService;
  preferences: UserPreferenceStore;
}

/** `/language` lists locales; `/language <code>` persists and confirms the choice. */
export const createLanguageCommand = (deps: LanguageCommandDeps): CommandHandler => async (ctx) => {
  const requested = ctx.args[0];
  const available = deps.translation.locales.join(', ');

  if (!requested) {
    await ctx.reply(ctx.t('language-list', { current: ctx.locale, available }));
    return;
  }

  const code = requested.toLowerCase();
  if (!deps.translation.hasLocale(code)) {
    await ctx.reply(ctx.t('language-invalid', { requested, available }));
    return;
  }

  try {
    await deps.preferences.setLanguage(ctx.userId, code);
  } catch {
    await ctx.reply(ctx.t('language-save-failed'));
    return;
  }

  // Confirm in the newly selected language.
  await ctx.reply(deps.translation.bind(code)('language-set', { locale: code }));
};
