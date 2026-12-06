import type { CommandHandler } from './types';

export const createPingCommand = (): CommandHandler => async (ctx) => {
  await ctx.reply(ctx.t('cmd-ping'));
};
