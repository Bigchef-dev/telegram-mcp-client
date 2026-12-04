import type { TraceStore } from '@shared/ports/trace-store';
import { threadIdOf, type CommandHandler } from './types';

export const createInspectCommand = (deps: { traces: TraceStore }): CommandHandler => async (ctx) => {
  const requestedId = ctx.args[0];
  const trace = requestedId
    ? await deps.traces.get(requestedId)
    : await deps.traces.getLast(threadIdOf(ctx));

  if (!trace) {
    await ctx.reply(requestedId ? 'Trace not found or expired.' : 'No trace available.');
    return;
  }
  await ctx.sendJsonFile(`trace-${trace.traceId}.json`, trace);
};
