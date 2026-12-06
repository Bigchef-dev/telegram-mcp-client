import { canUseAgent, resolveAccess } from '@shared/access';
import type { Context } from 'grammy';
import type { AppConfig } from '../config/env';
import type { AgentSelectionStore } from '../session/agent-selection-store';
import type { TranslateFn } from '../i18n';
import { threadIdOf, type CommandHandler } from './types';

export interface AgentsCommandDeps {
  config: AppConfig;
  selection: AgentSelectionStore;
}

const chooseWith = async (
  deps: AgentsCommandDeps,
  threadId: string,
  userId: string,
  agentId: string,
): Promise<boolean> => {
  const system = deps.config.SYSTEM_CONFIG;
  const decision = resolveAccess(system, userId);
  if (!canUseAgent(system, decision, agentId)) return false;
  await deps.selection.set(threadId, agentId, userId);
  return true;
};

/** `/agents` lists the agents the caller may use; `/agents <id>` selects one. */
export const createAgentsCommand = (deps: AgentsCommandDeps): CommandHandler => async (ctx) => {
  const system = deps.config.SYSTEM_CONFIG;
  const decision = resolveAccess(system, ctx.userId);
  const permitted = system.mastra.agents.filter((agent) => canUseAgent(system, decision, agent.id));

  if (ctx.args[0]) {
    const agentId = ctx.args[0];
    if (!(await chooseWith(deps, threadIdOf(ctx), ctx.userId, agentId))) {
      await ctx.reply(ctx.t('cmd-agents-denied'));
      return;
    }
    await ctx.reply(ctx.t('cmd-agents-selected', { agentId }));
    return;
  }

  if (permitted.length === 0) {
    await ctx.reply(ctx.t('cmd-agents-denied-assistant'));
    return;
  }
  const lines = permitted.map((agent) => `• ${agent.id} — ${agent.name}`).join('\n');
  await ctx.reply(ctx.t('cmd-agents-list', { lines }));
};

/** Handles `agent:<id>` inline-button presses (selection from a prompt). */
export const handleAgentCallback = async (
  ctx: Context,
  deps: AgentsCommandDeps,
  t: TranslateFn,
): Promise<boolean> => {
  const data = ctx.callbackQuery?.data;
  if (!data?.startsWith('agent:')) return false;
  const agentId = data.slice('agent:'.length);
  const chatId = String(ctx.chat?.id ?? ctx.from?.id ?? '0');
  const userId = String(ctx.from?.id ?? '0');
  const threadId = `${chatId}:${userId}`;
  const ok = await chooseWith(deps, threadId, userId, agentId);
  await ctx
    .answerCallbackQuery({ text: ok ? t('agents-selected-toast', { agentId }) : t('agents-not-allowed-toast') })
    .catch(() => undefined);
  if (ok) {
    await ctx.editMessageText(t('cmd-agents-selected', { agentId })).catch(() => undefined);
  }
  return true;
};
