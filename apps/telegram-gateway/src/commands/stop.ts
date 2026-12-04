import type { AbortRegistry } from '../agui/abort-registry';
import { threadIdOf, type CommandHandler } from './types';

export const createStopCommand = (deps: { aborts: AbortRegistry }): CommandHandler => async (ctx) => {
  const stopped = deps.aborts.abort(threadIdOf(ctx));
  if (stopped) {
    await ctx.reply('⏹️ Run stopped.');
  } else {
    await ctx.reply('No run in progress.');
  }
};
