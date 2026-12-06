import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  SystemConfigError,
  formatConfigError,
  listBots,
  loadSystemConfig,
  type BotBinding,
  type SystemConfig,
} from '@shared/config';

const booleanFromEnv = z
  .union([z.boolean(), z.string()])
  .transform((value) => value === true || value === 'true' || value === '1');

const EnvSchema = z.object({
  AGUI_ENDPOINT: z.string().url(),
  REDIS_URL: z.string().min(1),
  HISTORY_DEPTH: z.coerce.number().int().positive().default(20),
  RUN_MAX_DURATION_MS: z.coerce.number().int().positive().default(300000),
  LOCK_TTL_MS: z.coerce.number().int().positive().default(330000),
  DEBOUNCE_MS: z.coerce.number().int().positive().default(400),
  OUTBOUND_MAX_PER_TURN: z.coerce.number().int().positive().default(5),
  TELEGRAM_PAID_MEDIA_ENABLED: booleanFromEnv.default(false),
  OCR_ENGINE: z.literal('tesseract').default('tesseract'),
  OCR_MIN_CONFIDENCE: z.coerce.number().min(0).max(1).default(0.4),
  VOICE_GATEWAY_MODEL: z.string().min(1).default('voxtral-mini-latest'),
  MISTRAL_API_KEY: z.string().optional(),
  INTERNAL_JWT_SECRET: z.string().min(32).optional(),
});

type EnvConfig = z.infer<typeof EnvSchema>;

export type AppConfig = EnvConfig & {
  /** Gateway parameters resolved from the declarative system configuration. */
  OCR_ENABLED: boolean;
  OCR_PROVIDER?: string;
  OCR_ENDPOINT?: string;
  OCR_LANGUAGES: string[];
  /** IANA time zone used to describe the current date to the agent. */
  TIMEZONE: string;
  /** Human-validation suspension lifetime. */
  HITL_TTL_SECONDS: number;
  /** Default locale used when the preferred language is unavailable. */
  DEFAULT_LOCALE: string;
  /** Absolute path to the Fluent translation directory. */
  LOCALES_DIR: string;
  /** Agents bound to a dedicated Telegram bot (one bot per agent). */
  AGENT_BOTS: BotBinding[];
  /** Shared bot that routes to the agent selected in the conversation. */
  DEFAULT_BOT_TOKEN?: string;
  /** Raw shared configuration (read-only). */
  SYSTEM_CONFIG: SystemConfig;
};

export interface LoadConfigOptions {
  env?: NodeJS.ProcessEnv;
  configPath?: string;
  repoRoot?: string;
}

export function loadConfig(options: LoadConfigOptions = {}): AppConfig {
  const env = options.env ?? process.env;
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `- ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }

  let system;
  try {
    system = loadSystemConfig({
      ...(options.configPath ? { path: options.configPath } : {}),
      ...(options.repoRoot ? { repoRoot: options.repoRoot } : {}),
      env,
    });
  } catch (error) {
    if (error instanceof SystemConfigError) throw new Error(formatConfigError(error));
    throw error;
  }
  system.warnings.forEach((warning) => console.warn(warning));

  if (system.config.gateway.auth && !parsed.data.INTERNAL_JWT_SECRET && !system.config.gateway.auth.jwtSecret) {
    throw new Error('gateway.auth is configured but no signing secret could be resolved');
  }

  const bindings = listBots(system.config);
  if (!bindings.default && bindings.dedicated.length === 0) {
    throw new Error(
      'No Telegram bot is configured. Declare gateway.botToken or mastra.agents[].telegram.botToken in the system configuration.',
    );
  }

  return {
    ...parsed.data,
    DEBOUNCE_MS: system.config.gateway.debounceMs,
    HISTORY_DEPTH: system.config.gateway.maxHistoryMessages,
    OCR_ENABLED: system.config.gateway.ocr.enabled,
    ...(system.config.gateway.ocr.provider !== undefined
      ? { OCR_PROVIDER: system.config.gateway.ocr.provider }
      : {}),
    ...(system.config.gateway.ocr.endpoint !== undefined
      ? { OCR_ENDPOINT: system.config.gateway.ocr.endpoint }
      : {}),
    OCR_LANGUAGES: system.config.gateway.ocr.languages,
    TIMEZONE: system.config.gateway.timezone,
    HITL_TTL_SECONDS: system.config.gateway.hitlTtlSeconds,
    DEFAULT_LOCALE: system.config.gateway.language.defaultLocale,
    LOCALES_DIR: fileURLToPath(new URL('../../locales', import.meta.url)),
    AGENT_BOTS: bindings.dedicated,
    ...(bindings.default ? { DEFAULT_BOT_TOKEN: bindings.default.botToken } : {}),
    SYSTEM_CONFIG: system.config,
  };
}
