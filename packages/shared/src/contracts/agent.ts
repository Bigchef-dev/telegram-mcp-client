import { z } from 'zod';
import { AgUiToolDefinitionSchema } from './client-tools';

export const AgentTargetSchema = z.object({
  agentId: z.string().min(1),
  agentName: z.string().min(1),
  endpoint: z.string().url(),
  headers: z.record(z.string()).optional(),
  /** Front-end interaction tools the agent is authorised to request (FR-023). */
  tools: z.array(z.union([z.string().min(1), AgUiToolDefinitionSchema])).optional(),
});
export type AgentTarget = z.infer<typeof AgentTargetSchema>;

export const AgentConfigSchema = z.object({
  agentId: z.string().min(1),
  agentName: z.string().min(1),
  endpoint: z.string().url(),
  model: z.string().optional(),
  maxTokens: z.number().int().positive().optional(),
  conciseInstruction: z.string().optional(),
});
export type AgentConfig = z.infer<typeof AgentConfigSchema>;
