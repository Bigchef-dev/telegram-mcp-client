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
      '🧠 Conversation memory',
      `thread: ${threadId}`,
      `messages stored: ${history.length}`,
      `history depth: ${deps.historyDepth}`,
      'Agent-side semantic/working memory is kept by the Mastra server (LibSQL).',
    ].join('\n'),
  );
};
