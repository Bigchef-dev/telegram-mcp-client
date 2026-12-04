import type { AgentTargetResolver } from '@shared/ports/agent-target-resolver';
import type { TraceStore } from '@shared/ports/trace-store';
import { threadIdOf, type CommandContext, type CommandHandler } from './types';

const render = (
  ctx: CommandContext,
  agentId: string,
  agentName: string,
  lastTraceId: string,
): string =>
  [
    '🪪 <b>Identity</b>',
    `chat_id: ${ctx.chatId}`,
    `user_id: ${ctx.userId}`,
    'roles: user (static, F001)',
    `agent: ${agentName} (${agentId})`,
    `last_trace: ${lastTraceId}`,
  ].join('\n');

export const createWhoamiCommand = (deps: {
  resolver: AgentTargetResolver;
  traces: TraceStore;
}): CommandHandler => async (ctx) => {
  const threadId = threadIdOf(ctx);
  const agent = await deps.resolver.resolve({ threadId });
  const last = await deps.traces.getLast(threadId);
  await ctx.reply(render(ctx, agent.agentId, agent.agentName, last?.traceId ?? 'none'));
};
