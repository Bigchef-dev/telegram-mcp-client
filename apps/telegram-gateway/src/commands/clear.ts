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
    await ctx.reply(ctx.t('cmd-clear-failed'));
    return;
  }

  if (!deps.clearRemoteMemory) {
    await ctx.reply(ctx.t('cmd-clear-success'));
    return;
  }
  try {
    await deps.clearRemoteMemory(threadId);
    await ctx.reply(ctx.t('cmd-clear-success-remote'));
  } catch {
    await ctx.reply(ctx.t('cmd-clear-partial'));
  }
};
