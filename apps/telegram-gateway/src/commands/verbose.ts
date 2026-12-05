import { InlineKeyboard, type Context } from 'grammy';
import type { UserPreferenceStore } from '@shared/ports/user-preference-store';
import type { CommandHandler } from './types';

export interface VerboseDeps {
  preferences: UserPreferenceStore;
}

export interface VerboseCallbackDeps {
  preferences: UserPreferenceStore;
  logger?: { warn: (obj: unknown, msg?: string) => void };
}

const usage = 'Usage: /verbose on|off';

const parseTarget = (value: string | undefined): boolean | undefined => {
  if (value === 'on') return true;
  if (value === 'off') return false;
  return undefined;
};

export const createVerboseCommand = (deps: VerboseDeps): CommandHandler => async (ctx) => {
  const value = parseTarget(ctx.args[0]);
  if (ctx.args[0] && value === undefined) {
    await ctx.reply(usage);
    return;
  }
  if (value === undefined) {
    const enabled = await deps.preferences.getVerbose(ctx.userId).catch(() => false);
    await ctx.reply(`Diagnostic verbosity is ${enabled ? 'on' : 'off'}.`);
    return;
  }

  if (ctx.chatType === 'private' || ctx.chatType === undefined) {
    await deps.preferences.setVerbose(ctx.userId, value);
    await ctx.reply(`Diagnostic verbosity is now ${value ? 'on' : 'off'}.`);
    return;
  }

  const keyboard = new InlineKeyboard()
    .text(`✅ Enable for me`, `verbose:${ctx.userId}:confirm:${value ? 'on' : 'off'}`)
    .text('❌ Cancel', `verbose:${ctx.userId}:cancel:${value ? 'on' : 'off'}`);
  const warning =
    '⚠️ Diagnostic details will be visible to every participant in this chat. ' +
    'Values are masked and truncated. Continue?';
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
): Promise<boolean> => {
  const data = ctx.callbackQuery?.data;
  if (!data?.startsWith('verbose:')) return false;
  const [, userId, action, target] = data.split(':');
  if (!userId || !action) return false;
  if (String(ctx.from?.id ?? '') !== userId) {
    await ctx.answerCallbackQuery({ text: 'Only the requester can change this setting.' }).catch(() => undefined);
    return true;
  }
  if (action === 'cancel') {
    await ctx.editMessageText('Diagnostic verbosity unchanged.', { reply_markup: undefined }).catch(() => undefined);
    await ctx.answerCallbackQuery({ text: 'Cancelled' }).catch(() => undefined);
    return true;
  }
  const enabled = parseTarget(target);
  if (action !== 'confirm' || enabled === undefined) {
    await ctx.answerCallbackQuery({ text: 'Invalid request.' }).catch(() => undefined);
    return true;
  }
  try {
    await deps.preferences.setVerbose(userId, enabled);
  } catch (error) {
    deps.logger?.warn({ error }, 'failed to persist verbose preference');
    await ctx.answerCallbackQuery({ text: '⚠️ Could not save the preference.' }).catch(() => undefined);
    return true;
  }
  await ctx
    .editMessageText(`Diagnostic verbosity is now ${enabled ? 'on' : 'off'}.`, { reply_markup: undefined })
    .catch(() => undefined);
  await ctx.answerCallbackQuery({ text: enabled ? 'Enabled' : 'Disabled' }).catch(() => undefined);
  return true;
};
