import type { CommandHandler } from './types';

export const createStartCommand = (): CommandHandler => async (ctx) => {
  await ctx.reply(ctx.t('cmd-start'));
};
