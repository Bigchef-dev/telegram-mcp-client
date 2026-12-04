import { resolveAccess } from '@shared/access';
import type { AgentTargetResolver } from '@shared/ports/agent-target-resolver';
import type { TraceStore } from '@shared/ports/trace-store';
import type { AppConfig } from '../config/env';
import { threadIdOf, type CommandContext, type CommandHandler } from './types';

const render = (
  ctx: CommandContext,
  roles: readonly string[],
  agentId: string,
  agentName: string,
  lastTraceId: string,
): string =>
  [
    '🪪 <b>Identity</b>',
    `chat_id: ${ctx.chatId}`,
    `user_id: ${ctx.userId}`,
    `roles: ${roles.length > 0 ? roles.join(', ') : 'none'}`,
    `agent: ${agentName} (${agentId})`,
    `last_trace: ${lastTraceId}`,
  ].join('\n');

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
