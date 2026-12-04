export interface BotIdentity {
  id: number;
  username?: string;
}

export interface HealthBinding {
  /** Human label used in logs (agent id or "default"); never the token. */
  label: string;
  token: string;
}

export interface BotHealth {
  label: string;
  ok: boolean;
  latencyMs: number;
  username?: string;
  error?: string;
}

export interface HealthResult {
  ok: boolean;
  checkedAt: string;
  bots: BotHealth[];
}

export type GetMe = (token: string) => Promise<BotIdentity>;

/** Removes anything token-shaped from an error message before it is logged. */
export const sanitizeError = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/\d{6,}:[A-Za-z0-9_-]{8,}/g, '[bot-token]').slice(0, 200);
};

/**
 * Validates every declared bot token with Telegram's `getMe`. A token is valid
 * only when Telegram returns the matching bot identity; any failure (401, 404,
 * network, timeout) marks the container unhealthy.
 */
export async function checkBotTokens(
  bindings: readonly HealthBinding[],
  getMe: GetMe,
  now: () => number = Date.now,
): Promise<HealthResult> {
  const checkedAt = new Date(now()).toISOString();
  if (bindings.length === 0) {
    return {
      ok: false,
      checkedAt,
      bots: [{ label: 'none', ok: false, latencyMs: 0, error: 'no Telegram bot is configured' }],
    };
  }

  const bots = await Promise.all(
    bindings.map(async (binding): Promise<BotHealth> => {
      const startedAt = now();
      try {
        const identity = await getMe(binding.token);
        const latencyMs = Math.max(0, now() - startedAt);
        if (!identity || typeof identity.id !== 'number' || identity.id <= 0) {
          return { label: binding.label, ok: false, latencyMs, error: 'invalid getMe response' };
        }
        return {
          label: binding.label,
          ok: true,
          latencyMs,
          ...(identity.username ? { username: identity.username } : {}),
        };
      } catch (error) {
        return {
          label: binding.label,
          ok: false,
          latencyMs: Math.max(0, now() - startedAt),
          error: sanitizeError(error),
        };
      }
    }),
  );

  return { ok: bots.every((bot) => bot.ok), checkedAt, bots };
}
