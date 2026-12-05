import type { CommandHandler } from './types';

export const createHelpCommand = (): CommandHandler => async (ctx) => {
  await ctx.reply(
    [
      '🤖 Available commands',
      '/start — welcome message',
      '/help — this list',
      '/ping — connectivity check',
      '/memory — conversation memory info',
      '/memory_stats — detailed memory stats',
      '/clear — clear this conversation history',
      '/stop — interrupt the current run',
      '/inspect [trace_id] — download a run trace',
      '/whoami — show identity and last trace',
      '/verbose [on|off] — toggle diagnostic activity details',
    ].join('\n'),
  );
};
