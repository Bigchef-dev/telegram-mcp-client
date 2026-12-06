import type { CoreSessionStore } from '@shared/ports/core-session-store';
import { threadIdOf, type CommandHandler } from './types';

const HISTORY_PROBE = 1000;

export const createMemoryStatsCommand = (deps: {
  session: CoreSessionStore;
  historyDepth: number;
}): CommandHandler => async (ctx) => {
  const threadId = threadIdOf(ctx);
  const history = await deps.session.getHistory(threadId, HISTORY_PROBE);
  const last = history[history.length - 1];
  await ctx.reply(
    ctx.t('cmd-memory-stats', {
      chatId: ctx.chatId,
      userId: ctx.userId,
      count: history.length,
      depth: deps.historyDepth,
      last: last ? last.timestamp : 'none',
    }),
  );
};
