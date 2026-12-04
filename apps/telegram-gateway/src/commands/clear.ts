import type { CoreSessionStore } from '@shared/ports/core-session-store';
import type { AgentSelectionStore } from '../session/agent-selection-store';
import { threadIdOf, type CommandHandler } from './types';

export const createClearCommand = (deps: {
  session: CoreSessionStore;
  /** Also forgets the agent selected for this conversation. */
  selection?: AgentSelectionStore;
  /** Clears the agent-side (LibSQL) memory through the Mastra server. */
  clearRemoteMemory?: (threadId: string) => Promise<void>;
}): CommandHandler => async (ctx) => {
  const threadId = threadIdOf(ctx);
  try {
    await deps.session.clearThread(threadId);
    await deps.selection?.clear(threadId);
  } catch {
    await ctx.reply('❌ Failed to clear the conversation history.');
    return;
  }

  if (!deps.clearRemoteMemory) {
    await ctx.reply('✅ Your conversation history has been cleared.');
    return;
  }
  try {
    await deps.clearRemoteMemory(threadId);
    await ctx.reply('✅ Your conversation history and agent memory have been cleared.');
  } catch {
    await ctx.reply(
      '⚠️ Local history cleared, but the agent memory could not be cleared (is the Mastra server running?).',
    );
  }
};
