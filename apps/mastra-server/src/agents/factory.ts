import { Agent } from '@mastra/core';
import { mistral } from '@ai-sdk/mistral';
import type { Memory } from '@mastra/memory';
import type { AgentDefinition, SystemConfig } from '@shared/config';
import type { OutboundMessageInstruction } from '@shared/contracts/telegram-outbound';
import {
  createTelegramOutboundTool,
  createTelegramPollTool,
} from '../tools/telegram-outbound.tool';
import { selectToolsForAgent, type McpToolMap } from '../mcp/client';

export interface AgentFactoryDeps {
  memory: Memory;
  traceId: string;
  threadId: string;
  instructions?: string;
  mcpTools?: McpToolMap;
  onOutbound?: (instruction: OutboundMessageInstruction) => void;
}

/** Providers wired in this build. Declaring another provider is rejected at startup. */
export const SUPPORTED_MODEL_PROVIDERS = ['mistral'] as const;
export type SupportedModelProvider = (typeof SUPPORTED_MODEL_PROVIDERS)[number];

export interface ParsedModel {
  provider: string;
  modelId: string;
}

/** Splits `provider/model`; a bare model id defaults to the Mistral provider. */
export const parseModel = (model: string): ParsedModel => {
  const separator = model.indexOf('/');
  if (separator === -1) return { provider: 'mistral', modelId: model };
  return { provider: model.slice(0, separator), modelId: model.slice(separator + 1) };
};

export const isSupportedModel = (model: string): boolean =>
  (SUPPORTED_MODEL_PROVIDERS as readonly string[]).includes(parseModel(model).provider);

export const findAgentDefinition = (
  config: SystemConfig,
  id: string,
): AgentDefinition | null => config.mastra.agents.find((agent) => agent.id === id) ?? null;

/**
 * Resolves the agent for a run: an explicit id must be declared, otherwise the
 * configured default agent is used.
 */
export const resolveAgentDefinition = (
  config: SystemConfig,
  requestedId?: string,
): AgentDefinition | null =>
  requestedId ? findAgentDefinition(config, requestedId) : findAgentDefinition(config, config.mastra.defaultAgent);

/** Builds a Mastra agent from its declarative definition. */
export const createAgentFromDefinition = (
  definition: AgentDefinition,
  deps: AgentFactoryDeps,
): Agent => {
  const parsed = parseModel(definition.model);
  if (!(SUPPORTED_MODEL_PROVIDERS as readonly string[]).includes(parsed.provider)) {
    throw new Error(
      `Unsupported model provider "${parsed.provider}" for agent "${definition.id}" (supported: ${SUPPORTED_MODEL_PROVIDERS.join(', ')})`,
    );
  }

  return new Agent({
    name: definition.name,
    description: definition.description ?? definition.name,
    instructions: [
      definition.instructions ??
        `You are ${definition.name}. When the user asks for a poll, sondage, quiz or vote, you MUST call telegram_send_poll (never list the options as text). Use telegram_outbound for other native Telegram messages (contacts, locations, media). Answer concisely.`,
      ...(deps.instructions ? [deps.instructions] : []),
    ].join('\n'),
    memory: deps.memory,
    model: mistral(parsed.modelId),
    tools: {
      ...selectToolsForAgent(deps.mcpTools ?? {}, definition.mcpServers),
      telegram_outbound: createTelegramOutboundTool({
        traceId: deps.traceId,
        threadId: deps.threadId,
        ...(deps.onOutbound ? { onInstruction: deps.onOutbound } : {}),
      }),
      telegram_send_poll: createTelegramPollTool({
        traceId: deps.traceId,
        threadId: deps.threadId,
        ...(deps.onOutbound ? { onInstruction: deps.onOutbound } : {}),
      }),
    },
  });
};
