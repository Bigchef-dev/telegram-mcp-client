import type { CommandHandler } from './types';

export const createHelpCommand = (): CommandHandler => async (ctx) => {
  await ctx.reply(ctx.t('cmd-help'));
};
