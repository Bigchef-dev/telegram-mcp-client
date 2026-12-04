import { z } from 'zod';

const booleanFromEnv = z
  .union([z.boolean(), z.string()])
  .transform((value) => value === true || value === 'true' || value === '1');

const PLACEHOLDER_TOKEN = 'your_telegram_bot_token_here';

const EnvSchema = z.object({
  TELEGRAM_BOT_TOKEN: z
    .string()
    .min(1)
    .refine((token) => token !== PLACEHOLDER_TOKEN && token.includes(':'), {
      message:
        'TELEGRAM_BOT_TOKEN is invalid or still the placeholder. Set the real token from @BotFather in .env (format "123456:ABC...").',
    }),
  AGUI_ENDPOINT: z.string().url(),
  AGENT_ID: z.string().min(1),
  AGENT_NAME: z.string().min(1),
  REDIS_URL: z.string().min(1),
  HISTORY_DEPTH: z.coerce.number().int().positive().default(20),
  RUN_MAX_DURATION_MS: z.coerce.number().int().positive().default(300000),
  LOCK_TTL_MS: z.coerce.number().int().positive().default(330000),
  DEBOUNCE_MS: z.coerce.number().int().positive().default(400),
  OUTBOUND_MAX_PER_TURN: z.coerce.number().int().positive().default(5),
  TELEGRAM_PAID_MEDIA_ENABLED: booleanFromEnv.default(false),
  OCR_ENGINE: z.enum(['tesseract', 'tesseract-js']).default('tesseract'),
  OCR_MIN_CONFIDENCE: z.coerce.number().min(0).max(1).default(0.4),
  VOICE_GATEWAY_MODEL: z.string().min(1).default('voxtral-mini-latest'),
  MISTRAL_API_KEY: z.string().optional(),
});

export type AppConfig = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `- ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  return parsed.data;
}
