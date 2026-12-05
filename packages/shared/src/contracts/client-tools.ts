import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { OUTBOUND_KINDS, PollPayloadSchema } from './telegram-outbound';
import { HitlContextEntrySchema } from '../hitl/protocol';

const httpOrTgUrl = z
  .string()
  .url()
  .refine((value) => /^(https?:\/\/|tg:\/\/)/i.test(value) && !/^[^:]+:\/\/[^/@]+@/i.test(value), {
    message: 'expected an http(s) or tg:// URL without credentials',
  });

export const TelegramSendInputSchema = z
  .object({
    kind: z.enum(OUTBOUND_KINDS),
    payload: z.record(z.unknown()).default({}),
  })
  .strict();
export type TelegramSendInput = z.infer<typeof TelegramSendInputSchema>;

export const TelegramAttachUrlButtonInputSchema = z
  .object({
    label: z.string().min(1).max(64),
    url: httpOrTgUrl,
  })
  .strict();
export type TelegramAttachUrlButtonInput = z.infer<typeof TelegramAttachUrlButtonInputSchema>;

export const TelegramConfirmInputSchema = z
  .object({
    prompt: z.string().min(1).max(500),
    detail: z.string().max(2000).optional(),
    summary: z.string().min(1).max(200).optional(),
    context: z.array(HitlContextEntrySchema).max(6).optional(),
  })
  .strict();

export const TelegramSelectInputSchema = z
  .object({
    prompt: z.string().min(1).max(500),
    options: z.array(z.string().min(1).max(100)).min(2).max(10),
    summary: z.string().min(1).max(200).optional(),
    context: z.array(HitlContextEntrySchema).max(6).optional(),
  })
  .strict();

export const AgUiToolDefinitionSchema = z
  .object({
    name: z.string().min(1),
    description: z.string().min(1).max(500),
    parameters: z.record(z.unknown()),
  })
  .strict();
export type AgUiToolDefinition = z.infer<typeof AgUiToolDefinitionSchema>;

export const PendingClientToolSchema = z
  .object({
    toolCallId: z.string().min(1),
    name: z.string().min(1),
    arguments: z.unknown(),
    threadId: z.string().min(1),
    agentId: z.string().min(1),
    runId: z.string().min(1),
    sequence: z.number().int().min(0).default(0),
  })
  .strict();
export type PendingClientTool = z.infer<typeof PendingClientToolSchema>;

export const CLIENT_TOOL_MODES = ['client', 'server-suspend'] as const;
export type ClientToolMode = (typeof CLIENT_TOOL_MODES)[number];

export interface ClientToolDefinition {
  name: string;
  mode: ClientToolMode;
  description: string;
  inputSchema: z.ZodTypeAny;
  outputSchema?: z.ZodTypeAny;
}

const definitions: ClientToolDefinition[] = [
  {
    name: 'telegram_send',
    mode: 'client',
    description:
      'Send a native Telegram message (poll, contact, location, venue, dice, media, etc.) to the user.',
    inputSchema: TelegramSendInputSchema,
    outputSchema: z.object({
      status: z.enum(['sent', 'failed', 'throttled', 'rejected']),
      telegramMessageId: z.number().int().optional(),
      pollId: z.string().optional(),
      errorCode: z.string().optional(),
    }),
  },
  {
    name: 'telegram_send_poll',
    mode: 'client',
    description:
      'Send a native Telegram poll or quiz. Use this whenever the user asks for a poll, sondage, quiz or vote.',
    inputSchema: PollPayloadSchema,
    outputSchema: z.object({
      status: z.enum(['sent', 'failed', 'throttled', 'rejected']),
      telegramMessageId: z.number().int().optional(),
      pollId: z.string().optional(),
      errorCode: z.string().optional(),
    }),
  },
  {
    name: 'telegram_attach_url_button',
    mode: 'client',
    description: 'Attach a URL button under the current answer.',
    inputSchema: TelegramAttachUrlButtonInputSchema,
    outputSchema: z.object({
      status: z.literal('attached'),
      telegramMessageId: z.number().int().optional(),
      errorCode: z.string().optional(),
    }),
  },
  {
    name: 'telegram_confirm_action',
    mode: 'server-suspend',
    description: 'Ask the user to approve or reject an action before performing it.',
    inputSchema: TelegramConfirmInputSchema,
    outputSchema: z.object({ approved: z.boolean() }),
  },
  {
    name: 'telegram_select_option',
    mode: 'server-suspend',
    description: 'Ask the user to pick one option.',
    inputSchema: TelegramSelectInputSchema,
    outputSchema: z.object({ value: z.string() }),
  },
];

export const CLIENT_TOOL_DEFINITIONS: readonly ClientToolDefinition[] = definitions;
export const CLIENT_TOOL_NAMES = definitions.map((definition) => definition.name) as [
  string,
  ...string[],
];
export type ClientToolName = (typeof CLIENT_TOOL_NAMES)[number];

export const isClientToolName = (value: string): value is ClientToolName =>
  CLIENT_TOOL_NAMES.includes(value);

export const clientToolDefinition = (name: string): ClientToolDefinition | undefined =>
  definitions.find((definition) => definition.name === name);

export const toAgUiToolDefinition = (definition: ClientToolDefinition): AgUiToolDefinition => ({
  name: definition.name,
  description: definition.description,
  parameters: zodToJsonSchema(definition.inputSchema, {
    target: 'jsonSchema7',
    $refStrategy: 'none',
  }) as Record<string, unknown>,
});

export const CLIENT_AGUI_TOOLS: readonly AgUiToolDefinition[] = definitions.map(toAgUiToolDefinition);

export const clientToolsForAgent = (hitlToolNames: readonly string[]): AgUiToolDefinition[] =>
  CLIENT_AGUI_TOOLS.filter(
    (tool) =>
      clientToolDefinition(tool.name)?.mode === 'client' || hitlToolNames.includes(tool.name),
  );
