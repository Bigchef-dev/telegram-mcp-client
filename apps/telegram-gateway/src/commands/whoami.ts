import { resolveAccess } from '@shared/access';
import type { AgentTargetResolver } from '@shared/ports/agent-target-resolver';
import type { TraceStore } from '@shared/ports/trace-store';
import type { AppConfig } from '../config/env';
import { threadIdOf, type CommandContext, type CommandHandler } from './types';

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const render = (
  ctx: CommandContext,
  roles: readonly string[],
  agentId: string,
  agentName: string,
  lastTraceId: string,
): string =>
  ctx.t('cmd-whoami', {
    chatId: escapeHtml(ctx.chatId),
    userId: escapeHtml(ctx.userId),
    roles: escapeHtml(roles.length > 0 ? roles.join(', ') : 'none'),
    agentName: escapeHtml(agentName),
    agentId: escapeHtml(agentId),
    traceId: escapeHtml(lastTraceId),
  });

export const createWhoamiCommand = (deps: {
  resolver: AgentTargetResolver;
  traces: TraceStore;
  config: AppConfig;
}): CommandHandler => async (ctx) => {
  const threadId = threadIdOf(ctx);
  const decision = resolveAccess(deps.config.SYSTEM_CONFIG, ctx.userId);
  try {
    const agent = await deps.resolver.resolve({ threadId, userId: ctx.userId });
    const last = await deps.traces.getLast(threadId);
    await ctx.reply(render(ctx, decision.roles, agent.agentId, agent.agentName, last?.traceId ?? 'none'));
  } catch {
    await ctx.reply(render(ctx, decision.roles, 'none', 'no agent available', 'none'));
  }
};
