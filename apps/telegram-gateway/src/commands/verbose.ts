import { InlineKeyboard, type Context } from 'grammy';
import type { UserPreferenceStore } from '@shared/ports/user-preference-store';
import type { TranslateFn } from '../i18n';
import type { CommandHandler } from './types';

export interface VerboseDeps {
  preferences: UserPreferenceStore;
}

export interface VerboseCallbackDeps {
  preferences: UserPreferenceStore;
  logger?: { warn: (obj: unknown, msg?: string) => void };
}

const parseTarget = (value: string | undefined): boolean | undefined => {
  if (value === 'on') return true;
  if (value === 'off') return false;
  return undefined;
};

const stateOf = (t: TranslateFn, enabled: boolean): string =>
  t(enabled ? 'verbose-state-on' : 'verbose-state-off');

export const createVerboseCommand = (deps: VerboseDeps): CommandHandler => async (ctx) => {
  const value = parseTarget(ctx.args[0]);
  if (ctx.args[0] && value === undefined) {
    await ctx.reply(ctx.t('cmd-verbose-usage'));
    return;
  }
  if (value === undefined) {
    const enabled = await deps.preferences.getVerbose(ctx.userId).catch(() => false);
    await ctx.reply(ctx.t('cmd-verbose-state', { state: stateOf(ctx.t, enabled) }));
    return;
  }

  if (ctx.chatType === 'private' || ctx.chatType === undefined) {
    await deps.preferences.setVerbose(ctx.userId, value);
    await ctx.reply(ctx.t('cmd-verbose-set', { state: stateOf(ctx.t, value) }));
    return;
  }

  const keyboard = new InlineKeyboard()
    .text(ctx.t('verbose-confirm-enable'), `verbose:${ctx.userId}:confirm:${value ? 'on' : 'off'}`)
    .text(ctx.t('verbose-cancel'), `verbose:${ctx.userId}:cancel:${value ? 'on' : 'off'}`);
  const warning = ctx.t('cmd-verbose-warning');
  if (ctx.replyWithMarkup) {
    await ctx.replyWithMarkup(warning, { inline_keyboard: keyboard.inline_keyboard });
  } else {
    await ctx.reply(warning);
  }
};

/** Handles `verbose:{userId}:confirm|on|off`. Only the initiating user may answer. */
export const handleVerboseCallback = async (
  ctx: Context,
  deps: VerboseCallbackDeps,
  t: TranslateFn,
): Promise<boolean> => {
  const data = ctx.callbackQuery?.data;
  if (!data?.startsWith('verbose:')) return false;
  const [, userId, action, target] = data.split(':');
  if (!userId || !action) return false;
  if (String(ctx.from?.id ?? '') !== userId) {
    await ctx.answerCallbackQuery({ text: t('verbose-not-requester') }).catch(() => undefined);
    return true;
  }
  if (action === 'cancel') {
    await ctx.editMessageText(t('verbose-unchanged'), { reply_markup: undefined }).catch(() => undefined);
    await ctx.answerCallbackQuery({ text: t('verbose-cancelled') }).catch(() => undefined);
    return true;
  }
  const enabled = parseTarget(target);
  if (action !== 'confirm' || enabled === undefined) {
    await ctx.answerCallbackQuery({ text: t('verbose-invalid') }).catch(() => undefined);
    return true;
  }
  try {
    await deps.preferences.setVerbose(userId, enabled);
  } catch (error) {
    deps.logger?.warn({ error }, 'failed to persist verbose preference');
    await ctx.answerCallbackQuery({ text: t('verbose-save-failed') }).catch(() => undefined);
    return true;
  }
  await ctx
    .editMessageText(t('cmd-verbose-set', { state: stateOf(t, enabled) }), { reply_markup: undefined })
    .catch(() => undefined);
  await ctx.answerCallbackQuery({ text: t(enabled ? 'verbose-enabled-toast' : 'verbose-disabled-toast') }).catch(() => undefined);
  return true;
};
