/**
 * Versioned declarative configuration schema shared by both services.
 *
 * Extension rules: adding optional fields keeps `SYSTEM_CONFIG_VERSION`; any
 * breaking change (renamed/removed field, new required field, stricter type)
 * MUST increment the version and ship a documented migration.
 */
import { z } from 'zod';
import { DEFAULT_TIMEZONE, isValidTimeZone } from '../time/current-time';

export const SYSTEM_CONFIG_VERSION = 1;

const isHttpUrl = (value: string): boolean => /^https?:\/\//i.test(value);
const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'expected a lowercase slug');
const httpUrl = z
  .string()
  .url()
  .refine(isHttpUrl, { message: 'expected an http(s) URL' });

export const A2APeerSchema = z
  .object({
    id: slug,
    agentCardUrl: httpUrl,
  })
  .strict();
export type A2APeer = z.infer<typeof A2APeerSchema>;

/** Binds a Telegram bot to the agent that declares it (`botToken` is a `${VAR}` reference). */
export const TelegramBindingSchema = z
  .object({
    botToken: z
      .string()
      .min(1)
      .refine((value) => !/\s/.test(value) && value.includes(':'), {
        message: 'expected a Telegram bot token ("<bot_id>:<secret>")',
      }),
  })
  .strict();
export type TelegramBinding = z.infer<typeof TelegramBindingSchema>;

export const AgentDefinitionSchema = z
  .object({
    id: slug,
    name: z.string().min(1).max(200),
    description: z.string().max(1000).optional(),
    model: z.string().min(1),
    instructions: z.string().min(1).max(8000).optional(),
    allowedRoles: z.array(z.string().min(1)).refine((roles) => new Set(roles).size === roles.length, {
      message: 'roles must be unique',
    }).default([]),
    mcpServers: z.array(z.string().min(1)).refine((servers) => new Set(servers).size === servers.length, {
      message: 'integration identifiers must be unique',
    }).default([]),
    a2aPeers: z.array(A2APeerSchema).default([]),
    telegram: TelegramBindingSchema.optional(),
  })
  .strict()
  .superRefine((agent, ctx) => {
    const ids = new Set<string>();
    agent.a2aPeers.forEach((peer, index) => {
      if (ids.has(peer.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['a2aPeers', index, 'id'],
          message: `duplicate A2A peer id "${peer.id}"`,
        });
      }
      ids.add(peer.id);
    });
  });
export type AgentDefinition = z.infer<typeof AgentDefinitionSchema>;

export const OcrSettingsSchema = z
  .object({
    enabled: z.boolean().default(false),
    provider: z.string().min(1).optional(),
    endpoint: httpUrl.optional(),
    languages: z.array(z.string().regex(/^[a-z]{3}$/)).min(1).default(['eng', 'fra']),
  })
  .strict()
  .superRefine((ocr, ctx) => {
    if (!ocr.enabled) return;
    if (!ocr.provider) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['provider'],
        message: 'required when OCR is enabled',
      });
    }
    if (!ocr.endpoint) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endpoint'],
        message: 'required when OCR is enabled',
      });
    }
  });
export type OcrSettings = z.infer<typeof OcrSettingsSchema>;

export const GatewaySettingsSchema = z
  .object({
    debounceMs: z.number().int().min(0).max(5000).default(400),
    timezone: z
      .string()
      .min(1)
      .default(DEFAULT_TIMEZONE)
      .refine(isValidTimeZone, { message: 'expected an IANA time zone (e.g. "Europe/Paris")' }),
    maxHistoryMessages: z.number().int().min(1).max(1000).default(20),
    ocr: OcrSettingsSchema.default({}),
  })
  .strict();
export type GatewaySettings = z.infer<typeof GatewaySettingsSchema>;

const envRecord = z.record(z.string(), z.string());

export const StdioMcpServerSchema = z
  .object({
    id: slug,
    transport: z.literal('stdio'),
    command: z
      .string()
      .min(1)
      .refine((value) => !/\s/.test(value), {
        message: 'must be the executable only; put arguments in args',
      }),
    args: z.array(z.string()).default([]),
    env: envRecord.default({}),
    cwd: z.string().min(1).optional(),
  })
  .strict();

export const HttpSseMcpServerSchema = z
  .object({
    id: slug,
    transport: z.literal('http-sse'),
    url: httpUrl,
    headers: envRecord.default({}),
  })
  .strict();

export const McpServerSchema = z.discriminatedUnion('transport', [
  StdioMcpServerSchema,
  HttpSseMcpServerSchema,
]);
export type McpServerDefinition = z.infer<typeof McpServerSchema>;
export type StdioMcpServer = z.infer<typeof StdioMcpServerSchema>;
export type HttpSseMcpServer = z.infer<typeof HttpSseMcpServerSchema>;

export const AgentPlatformSettingsSchema = z
  .object({
    defaultAgent: z.string().min(1),
    mcpServers: z.array(McpServerSchema).default([]),
    agents: z.array(AgentDefinitionSchema).min(1),
  })
  .strict()
  .superRefine((platform, ctx) => {
    const seen = new Set<string>();
    platform.agents.forEach((agent, index) => {
      if (seen.has(agent.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['agents', index, 'id'],
          message: `duplicate agent id "${agent.id}"`,
        });
      }
      seen.add(agent.id);
    });
    if (!seen.has(platform.defaultAgent)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['defaultAgent'],
        message: `references unknown agent "${platform.defaultAgent}"`,
      });
    }

    const tokens = new Set<string>();
    platform.agents.forEach((agent, index) => {
      const token = agent.telegram?.botToken;
      if (!token) return;
      if (tokens.has(token)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['agents', index, 'telegram', 'botToken'],
          message: 'a Telegram bot token can only be bound to one agent',
        });
      }
      tokens.add(token);
    });

    const servers = new Set<string>();
    platform.mcpServers.forEach((server, index) => {
      if (servers.has(server.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['mcpServers', index, 'id'],
          message: `duplicate MCP server id "${server.id}"`,
        });
      }
      servers.add(server.id);
    });
    platform.agents.forEach((agent, agentIndex) => {
      agent.mcpServers.forEach((serverId, refIndex) => {
        if (!servers.has(serverId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['agents', agentIndex, 'mcpServers', refIndex],
            message: `references unknown MCP server "${serverId}"`,
          });
        }
      });
    });
  });
export type AgentPlatformSettings = z.infer<typeof AgentPlatformSettingsSchema>;


export const SECRET_PATTERNS: RegExp[] = [
  /Bearer\s+[A-Za-z0-9._-]+/i,
  /sk-[A-Za-z0-9]{16,}/,
  /eyJ[\w-]+\.[\w-]+\.[\w-]+/,
];

const isTokenBucket = (path: Array<string | number>): boolean =>
  (path.length === 5 &&
    path[0] === 'mastra' &&
    path[1] === 'mcpServers' &&
    typeof path[2] === 'number' &&
    (path[3] === 'env' || path[3] === 'headers')) ||
  // Bot tokens are validated as `${VAR}` references before interpolation.
  (path.length === 5 &&
    path[0] === 'mastra' &&
    path[1] === 'agents' &&
    typeof path[2] === 'number' &&
    path[3] === 'telegram' &&
    path[4] === 'botToken');

const walkForSecrets = (
  value: unknown,
  path: Array<string | number>,
  ctx: z.RefinementCtx,
): void => {
  // Secrets are validated before interpolation, where `${VAR}` is still visible.
  if (isTokenBucket(path)) return;
  if (typeof value === 'string') {
    if (SECRET_PATTERNS.some((pattern) => pattern.test(value))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path,
        message: 'value looks like a secret; reference it through ${VAR} from the environment',
      });
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => walkForSecrets(item, [...path, index], ctx));
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      walkForSecrets(child, [...path, key], ctx);
    }
  }
};

export const SystemConfigSchema = z
  .object({
    version: z.literal(SYSTEM_CONFIG_VERSION),
    gateway: GatewaySettingsSchema.default({}),
    mastra: AgentPlatformSettingsSchema,
  })
  .strict()
  .superRefine((config, ctx) => walkForSecrets(config, [], ctx));
export type SystemConfig = z.infer<typeof SystemConfigSchema>;
