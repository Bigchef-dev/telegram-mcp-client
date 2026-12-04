import type { CoreSessionStore } from '@shared/ports/core-session-store';
import type { AbortRegistry } from '../agui/abort-registry';
import { threadIdOf, type CommandHandler } from './types';

export const createStopCommand = (deps: {
  aborts: AbortRegistry;
  session: CoreSessionStore;
}): CommandHandler => async (ctx) => {
  const threadId = threadIdOf(ctx);
  const stopped = deps.aborts.abort(threadId);
  // Always clear the Redis lock: a crashed or restarted run can leave it behind.
  await deps.session.forceReleaseLock(threadId).catch(() => undefined);

  if (stopped) {
    await ctx.reply('⏹️ Run stopped.');
  } else {
    await ctx.reply('No run in progress. Cleared any stale lock.');
  }
};
