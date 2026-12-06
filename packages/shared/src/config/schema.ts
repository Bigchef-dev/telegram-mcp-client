/**
 * Versioned declarative configuration schema shared by both services.
 *
 * Extension rules: adding optional fields keeps `SYSTEM_CONFIG_VERSION`; any
 * breaking change (renamed/removed field, new required field, stricter type)
 * MUST increment the version and ship a documented migration.
 */
import { z } from 'zod';
import { HITL_TOOL_NAMES } from '../hitl/catalog';
import { refineRelations } from './relations';
import { DEFAULT_TIMEZONE, isValidTimeZone } from '../time/current-time';

export const SYSTEM_CONFIG_VERSION = 1;

const isHttpUrl = (value: string): boolean => /^https?:\/\//i.test(value);
const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'expected a lowercase slug');
const httpUrl = z
  .string()
  .url()
  .refine(isHttpUrl, { message: 'expected an http(s) URL' });

/** A `${VAR}` reference; resolved from the environment at load time. */
export const ENV_REFERENCE_PATTERN = /^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/;
/** The NAME of an environment variable (not its value). */
export const ENV_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const envName = z
  .string()
  .min(1)
  .max(128)
  .regex(ENV_NAME_PATTERN, 'expected an environment variable name');

const uniqueStrings = (list: string[]): boolean => new Set(list).size === list.length;

const uniqueList = z
  .array(z.string().min(1))
  .refine((list) => uniqueStrings(list), { message: 'entries must be unique' });

export const A2APeerSchema = z
  .object({
    id: slug,
    agentCardUrl: httpUrl,
    /**
     * Environment variable holding the peer's public key. Optional for inline
     * peers so pre-extension documents keep starting; a peer without a key can
     * never be delegated to (FR-015).
     */
    verifyKeyEnv: envName.optional(),
    timeoutMs: z.number().int().min(1000).max(120000).default(30000),
    propagateUserJwt: z.boolean().default(false),
  })
  .strict();
export type A2APeer = z.infer<typeof A2APeerSchema>;

/** Binds a Telegram bot to the agent that declares it (`botToken` is a `${VAR}` reference). */
const botTokenValue = z
  .string()
  .min(1)
  .refine((value) => !/\s/.test(value) && value.includes(':'), {
    message: 'expected a Telegram bot token ("<bot_id>:<secret>")',
  });

export const TelegramBindingSchema = z
  .object({
    // Shape validated after interpolation; the document must use a ${VAR} reference
    // (enforced before interpolation by secret-references.ts).
    botToken: botTokenValue,
  })
  .strict();
export type TelegramBinding = z.infer<typeof TelegramBindingSchema>;

const AgentCommonShape = {
  id: slug,
  name: z.string().min(1).max(200),
  description: z.string().max(1000).optional(),
  allowedRoles: uniqueList.default([]),
  telegram: TelegramBindingSchema.optional(),
};

/** Agent executed by the local Mastra runtime. */
export const LocalAgentSchema = z
  .object({
    ...AgentCommonShape,
    type: z.literal('mastra-local').optional(),
    model: z.string().min(1),
    instructions: z.string().min(1).max(8000).optional(),
    mcpServers: uniqueList.default([]),
    a2aPeers: z.array(A2APeerSchema).default([]),
    subAgents: uniqueList.default([]),
    hitlTools: z
      .array(z.enum(HITL_TOOL_NAMES))
      .refine((tools) => uniqueStrings(tools), {
        message: 'tools must be unique',
      })
      .default([]),
  })
  .strict();

/** Remote agent reached over the A2A protocol. */
export const RemoteAgentSchema = z
  .object({
    ...AgentCommonShape,
    type: z.literal('a2a-remote'),
    agentCardUrl: httpUrl,
    verifyKeyEnv: envName,
    timeoutMs: z.number().int().min(1000).max(120000).default(30000),
    propagateUserJwt: z.boolean().default(false),
    authStrategy: z.enum(['propagate-jwt', 'service']).default('service'),
  })
  .strict()
  .superRefine((agent, ctx) => {
    if (agent.propagateUserJwt && agent.authStrategy !== 'propagate-jwt') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['authStrategy'],
        message: 'must be "propagate-jwt" when propagateUserJwt is true',
      });
    }
  });

export const AgentDefinitionSchema = z
  .union([RemoteAgentSchema, LocalAgentSchema])
  .transform((agent) =>
    agent.type === 'a2a-remote' ? agent : { ...agent, type: 'mastra-local' as const },
  );
export type LocalAgentDefinition = z.infer<typeof LocalAgentSchema> & { type: 'mastra-local' };
export type RemoteAgentDefinition = z.infer<typeof RemoteAgentSchema>;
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

export const AuthSettingsSchema = z
  .object({
    jwtSecret: z.string().min(1).max(500),
    jwtTtlSeconds: z.number().int().min(30).max(3600).default(300),
    defaultRoles: uniqueList.default([]),
  })
  .strict();
export type AuthSettings = z.infer<typeof AuthSettingsSchema>;

export const RoleGrantSchema = z
  .object({
    allowedAgents: uniqueList,
    allowedMcpServers: uniqueList,
  })
  .strict();
export type RoleGrant = z.infer<typeof RoleGrantSchema>;

export const UserEntrySchema = z
  .object({
    username: z.string().min(1).max(64).optional(),
    roles: z.array(z.string().min(1)).min(1).refine((list) => uniqueStrings(list), {
      message: 'roles must be unique',
    }),
  })
  .strict();
export type UserEntry = z.infer<typeof UserEntrySchema>;

const roleName = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, 'expected a lowercase role name');
const telegramUserId = z.string().regex(/^[0-9]{1,20}$/, 'expected a Telegram user id');

export const AccessControlSchema = z
  .object({
    roles: z
      .record(roleName, RoleGrantSchema)
      .refine((roles) => Object.keys(roles).length > 0, { message: 'at least one role is required' }),
    users: z.record(telegramUserId, UserEntrySchema).optional(),
  })
  .strict();
export type AccessControl = z.infer<typeof AccessControlSchema>;

const localeId = z
  .string()
  .regex(/^[a-z]{2}(-[A-Z]{2})?$/, 'expected a locale id such as "en" or "fr-CA"');

export const LanguageSettingsSchema = z
  .object({
    defaultLocale: localeId.default('en'),
  })
  .strict();
export type LanguageSettings = z.infer<typeof LanguageSettingsSchema>;

export const GatewaySettingsSchema = z
  .object({
    botToken: botTokenValue.optional(),
    debounceMs: z.number().int().min(0).max(5000).default(400),
    timezone: z
      .string()
      .min(1)
      .default(DEFAULT_TIMEZONE)
      .refine(isValidTimeZone, { message: 'expected an IANA time zone (e.g. "Europe/Paris")' }),
    maxHistoryMessages: z.number().int().min(1).max(1000).default(20),
    hitlTtlSeconds: z.number().int().min(30).max(86400).default(3600),
    ocr: OcrSettingsSchema.default({}),
    language: LanguageSettingsSchema.default({}),
    auth: AuthSettingsSchema.optional(),
  })
  .strict();
export type GatewaySettings = z.infer<typeof GatewaySettingsSchema>;

const envRecord = z.record(z.string(), z.string());

const McpCommonShape = {
  id: slug,
  forwardUserJwt: z.boolean().default(false),
  requireApprovalTools: uniqueList.default([]),
};

export const StdioMcpServerSchema = z
  .object({
    ...McpCommonShape,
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
    ...McpCommonShape,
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
  .strict();
export type AgentPlatformSettings = z.infer<typeof AgentPlatformSettingsSchema>;

export const SECRET_PATTERNS: RegExp[] = [
  /Bearer\s+[A-Za-z0-9._-]+/i,
  /sk-[A-Za-z0-9]{16,}/,
  /eyJ[\w-]+\.[\w-]+\.[\w-]+/,
];

/** Paths whose value is a deliberate `${VAR}` reference or an env variable name. */
const isReferenceSlot = (path: ReadonlyArray<string | number>): boolean => {
  if (path.length === 2 && path[0] === 'gateway' && path[1] === 'botToken') return true;
  if (path.length === 3 && path[0] === 'gateway' && path[1] === 'auth' && path[2] === 'jwtSecret') {
    return true;
  }
  if (
    path.length === 5 &&
    path[0] === 'mastra' &&
    path[1] === 'agents' &&
    typeof path[2] === 'number' &&
    path[3] === 'telegram' &&
    path[4] === 'botToken'
  ) {
    return true;
  }
  return false;
};

const isTokenBucket = (path: ReadonlyArray<string | number>): boolean =>
  (path.length === 5 &&
    path[0] === 'mastra' &&
    path[1] === 'mcpServers' &&
    typeof path[2] === 'number' &&
    (path[3] === 'env' || path[3] === 'headers')) ||
  isReferenceSlot(path);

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
    accessControl: AccessControlSchema.optional(),
    mastra: AgentPlatformSettingsSchema,
  })
  .strict()
  .superRefine((config, ctx) => {
    if (config.accessControl && !config.gateway.auth) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['gateway', 'auth'],
        message: 'required when accessControl is declared',
      });
    }
    refineRelations(config, ctx);
    walkForSecrets(config, [], ctx);
  });
export type SystemConfig = z.infer<typeof SystemConfigSchema>;
