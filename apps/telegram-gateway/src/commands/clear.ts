import type { CoreSessionStore } from '@shared/ports/core-session-store';
import { threadIdOf, type CommandHandler } from './types';

export const createClearCommand = (deps: { session: CoreSessionStore }): CommandHandler => async (
  ctx,
) => {
  try {
    await deps.session.clearThread(threadIdOf(ctx));
    await ctx.reply('✅ Your conversation history has been cleared.');
  } catch {
    await ctx.reply('❌ Failed to clear the conversation history.');
  }
};
