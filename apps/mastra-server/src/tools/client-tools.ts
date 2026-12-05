import { createTool } from '@mastra/core';
import {
  CLIENT_TOOL_DEFINITIONS,
  clientToolDefinition,
  type ClientToolDefinition,
} from '@shared/contracts/client-tools';

/**
 * Client-executed tools (no `execute`): Mastra streams the call and waits for
 * the gateway to return the result on a follow-up request.
 */
export const createClientTools = (allowedNames: readonly string[]): Record<string, unknown> => {
  const tools: Record<string, unknown> = {};
  for (const definition of CLIENT_TOOL_DEFINITIONS) {
    if (definition.mode !== 'client' || !allowedNames.includes(definition.name)) continue;
    tools[definition.name] = createTool({
      id: definition.name,
      description: definition.description,
      inputSchema: definition.inputSchema,
      ...(definition.outputSchema ? { outputSchema: definition.outputSchema } : {}),
    } as never);
  }
  return tools;
};

export const isClientExecutedTool = (name: string): boolean =>
  clientToolDefinition(name)?.mode === 'client';

export type { ClientToolDefinition };
