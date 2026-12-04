import 'dotenv/config';
import { Bot } from 'grammy';
import { listBots } from '@shared/config';
import { loadConfig } from './config/env';
import { checkBotTokens, type HealthBinding } from './health/check';

const GET_ME_TIMEOUT_MS = Number(process.env.HEALTHCHECK_TIMEOUT_MS ?? 5000);

const withTimeout = <T>(promise: Promise<T>, timeoutMs: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`getMe timed out after ${timeoutMs} ms`)), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });

/**
 * Container healthcheck: every declared bot token must pass Telegram `getMe`.
 * Exits 0 when healthy, 1 otherwise. Never prints a token.
 */
async function main(): Promise<void> {
  let bindings: HealthBinding[];
  try {
    const config = loadConfig();
    const declared = listBots(config.SYSTEM_CONFIG);
    bindings = [
      ...(declared.default ? [{ label: 'default', token: declared.default.botToken }] : []),
      ...declared.dedicated.map((binding) => ({
        label: binding.agentId ?? 'agent',
        token: binding.botToken,
      })),
    ];
  } catch (error) {
    console.error(
      JSON.stringify({
        ok: false,
        checkedAt: new Date().toISOString(),
        bots: [
          {
            label: 'config',
            ok: false,
            latencyMs: 0,
            error: error instanceof Error ? error.message : String(error),
          },
        ],
      }),
    );
    process.exitCode = 1;
    return;
  }

  const result = await checkBotTokens(bindings, (token) =>
    withTimeout(new Bot(token).api.getMe(), GET_ME_TIMEOUT_MS),
  );
  console.log(JSON.stringify(result));
  // Let stdout drain; grammY keeps no timer open for a single getMe call.
  process.exitCode = result.ok ? 0 : 1;
}

void main();
