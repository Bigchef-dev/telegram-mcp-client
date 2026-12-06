import type { CoreSessionStore } from '@shared/ports/core-session-store';
import { threadIdOf, type CommandHandler } from './types';

const HISTORY_PROBE = 1000;

export const createMemoryCommand = (deps: {
  session: CoreSessionStore;
  historyDepth: number;
}): CommandHandler => async (ctx) => {
  const threadId = threadIdOf(ctx);
  const history = await deps.session.getHistory(threadId, HISTORY_PROBE);
  await ctx.reply(
    [
      ctx.t('cmd-memory', { thread: threadId, depth: deps.historyDepth }),
      ctx.t('cmd-memory-messages', { count: history.length }),
    ].join('\n'),
  );
};
