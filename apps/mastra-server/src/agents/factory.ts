import { Agent, createTool } from '@mastra/core';
import { mistral } from '@ai-sdk/mistral';
import type { Memory } from '@mastra/memory';
import { z } from 'zod';
import type { AgentDefinition, LocalAgentDefinition, SystemConfig } from '@shared/config';
import type { OutboundMessageInstruction } from '@shared/contracts/telegram-outbound';
import {
  createTelegramOutboundTool,
  createTelegramPollTool,
} from '../tools/telegram-outbound.tool';
import {
  createTelegramConfirmTool,
  createTelegramSelectTool,
  withApproval,
  type HitlRuntime,
} from '../tools/hitl.tool';
import type { McpToolMap } from '../mcp/client';

export interface AgentFactoryDeps {
  memory: Memory;
  traceId: string;
  threadId: string;
  instructions?: string;
  /** Tools of the integrations granted for this run. */
  mcpTools?: McpToolMap;
  /** Integration ids this run may use; tools of other servers are dropped. */
  allowedServers?: readonly string[];
  /** Namespaced tool names that require a human approval (FR-036). */
  approvalRequired?: ReadonlySet<string>;
  requestApproval?: (toolName: string) => Promise<boolean>;
  /** Operator-authorised front-end interaction tools (FR-023). */
  hitl?: HitlRuntime;
  /** Delegation tools for the sub-agents / peers this agent may call. */
  delegationTools?: DelegationToolSpec[];
  onOutbound?: (instruction: OutboundMessageInstruction) => void;
}

export interface DelegationToolSpec {
  id: string;
  targetId: string;
  targetName: string;
  execute: (message: string) => Promise<string>;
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

/** Tool id for a delegation target (`a2a_<sanitised>`), capped at 64 bytes. */
export const delegationToolId = (targetId: string): string =>
  `a2a_${targetId.toLowerCase().replace(/[^a-z0-9_-]/g, '_')}`.slice(0, 64);

const DelegationInput = z.object({
  message: z.string().min(1).max(8000).describe('The request to send to the sub-agent'),
});

/** Builds a local Mastra agent from its declarative definition. */
export const createAgentFromDefinition = (
  definition: LocalAgentDefinition,
  deps: AgentFactoryDeps,
): Agent => {
  if ((definition as { type: string }).type === 'a2a-remote') {
    throw new Error(`Agent "${definition.id}" is remote and must be delegated, not built locally`);
  }
  const parsed = parseModel(definition.model);
  if (!(SUPPORTED_MODEL_PROVIDERS as readonly string[]).includes(parsed.provider)) {
    throw new Error(
      `Unsupported model provider "${parsed.provider}" for agent "${definition.id}" (supported: ${SUPPORTED_MODEL_PROVIDERS.join(', ')})`,
    );
  }

  const allowedPrefixes = deps.allowedServers?.map((id) => `${id}_`);
  const tools: Record<string, unknown> = {};
  for (const [name, tool] of Object.entries(deps.mcpTools ?? {})) {
    if (allowedPrefixes && !allowedPrefixes.some((prefix) => name.startsWith(prefix))) continue;
    if (deps.approvalRequired?.has(name) && deps.requestApproval) {
      tools[name] = withApproval(tool as object, () => deps.requestApproval!(name));
    } else {
      tools[name] = tool;
    }
  }

  for (const tool of definition.hitlTools) {
    if (!deps.hitl) {
      throw new Error(`Agent "${definition.id}" declares hitlTools but no HITL runtime is available`);
    }
    tools[tool] =
      tool === 'telegram_confirm_action'
        ? createTelegramConfirmTool(deps.hitl)
        : createTelegramSelectTool(deps.hitl);
  }

  for (const delegation of deps.delegationTools ?? []) {
    tools[delegation.id] = createTool({
      id: delegation.id,
      description: `Delegate a request to ${delegation.targetName}.`,
      inputSchema: DelegationInput,
      execute: async ({ context }) => ({ text: await delegation.execute(context.message) }),
    });
  }

  tools.telegram_outbound = createTelegramOutboundTool({
    traceId: deps.traceId,
    threadId: deps.threadId,
    ...(deps.onOutbound ? { onInstruction: deps.onOutbound } : {}),
  });
  tools.telegram_send_poll = createTelegramPollTool({
    traceId: deps.traceId,
    threadId: deps.threadId,
    ...(deps.onOutbound ? { onInstruction: deps.onOutbound } : {}),
  });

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
    tools: tools as never,
  });
};
