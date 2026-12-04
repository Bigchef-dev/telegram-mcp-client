import type { CommandHandler } from './types';

export const createStartCommand = (): CommandHandler => async (ctx) => {
  await ctx.reply(
    '👋 Welcome! Send a message to talk to the agent.\n\n' +
      'Commands:\n' +
      '/stop — interrupt the current run\n' +
      '/inspect [trace_id] — download a run trace\n' +
      '/whoami — show identity and last trace',
  );
};
