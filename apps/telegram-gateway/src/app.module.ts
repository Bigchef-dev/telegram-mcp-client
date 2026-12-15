import { Injectable, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import Redis from 'ioredis';
import { run, type RunnerHandle } from '@grammyjs/runner';
import { listBots } from '@shared/config';
import { createAgUiClient } from './agui/client';
import { AbortRegistry } from './agui/abort-registry';
import { ConfigAgentTargetResolver } from './auth/resolver';
import { createBot } from './bot/bot';
import { loadConfig } from './config/env';
import { RedisHitlStore } from './hitl/store';
import type { RedisLike } from './session/redis-core-session-store';
import { RedisCoreSessionStore } from './session/redis-core-session-store';
import { RedisAgentSelectionStore } from './session/agent-selection-store';
import { RedisUserPreferenceStore } from './session/redis-user-preference-store';
import { RedisClientToolDedupe } from './tools/client-tool-dedupe';
import { RedisTraceStore } from './trace/redis-trace-store';
import { TranslationService } from './i18n';

type RedisWithExtras = RedisLike & {
  expire(key: string, seconds: number): Promise<number>;
  del(...keys: string[]): Promise<number>;
  disconnect(): void;
};

type RunningBot = {
  label: string;
  bot: ReturnType<typeof createBot>;
  resolve: () => Promise<void>;
  runner?: RunnerHandle;
};

/** Owns the bot lifecycles and is started by the Nest application context. */
@Injectable()
export class GatewayService implements OnApplicationShutdown {
  private readonly logger = new Logger(GatewayService.name);
  private bots: RunningBot[] = [];
  private redis: RedisWithExtras | null = null;
  private shuttingDown = false;

  async start(): Promise<void> {
    const config = loadConfig();
    this.redis = new Redis(config.REDIS_URL) as unknown as RedisWithExtras;
    const session = new RedisCoreSessionStore(this.redis);
    const traces = new RedisTraceStore(this.redis);
    const selection = new RedisAgentSelectionStore(this.redis);
    const hitlStore = new RedisHitlStore(this.redis);
    const preferences = new RedisUserPreferenceStore(this.redis);
    const clientToolDedupe = new RedisClientToolDedupe(this.redis);
    const agui = createAgUiClient();
    const aborts = new AbortRegistry();
    const translation = await TranslationService.create({
      defaultLocale: config.DEFAULT_LOCALE,
      directory: config.LOCALES_DIR,
    });

    const bindings = listBots(config.SYSTEM_CONFIG);
    const specs: Array<{ token: string; fixedAgentId?: string; label: string }> = [];
    if (bindings.default) {
      specs.push({ token: bindings.default.botToken, label: 'default' });
    }
    for (const binding of bindings.dedicated) {
      specs.push({
        token: binding.botToken,
        ...(binding.agentId ? { fixedAgentId: binding.agentId } : {}),
        label: binding.agentId ?? 'agent',
      });
    }

    this.bots = specs.map((spec) => {
      const resolver = new ConfigAgentTargetResolver({
        config,
        selection,
        ...(spec.fixedAgentId ? { fixedAgentId: spec.fixedAgentId } : {}),
      });
      const bot = createBot(spec.token, {
        session,
        traces,
        resolver,
        agui,
        aborts,
        config,
        hitlStore,
        selection,
        preferences,
        clientToolDedupe,
        translation,
        signForUser: (userId, chatId) => resolver.signFor(userId, chatId),
      });
      return { label: spec.label, bot, resolve: () => bot.init() };
    });

    for (const running of this.bots) {
      this.logger.log(`Starting telegram bot (${running.label})`);
      try {
        await running.resolve();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(
          `Telegram bot "${running.label}" failed to start. Check its botToken "${'${VAR}'}" value in the environment (invalid tokens usually return 404 from getMe). Cause: ${message}`,
        );
      }
      this.startRunner(running);
    }
  }

  /**
   * Starts long polling. The runner task rejects when Telegram stays
   * unreachable past its retry budget (or on 401/409); without a handler this
   * becomes an unhandled rejection and kills the process.
   */
  private startRunner(running: RunningBot): void {
    // Concurrent update handling: a suspended HITL run must not block the
    // callback_query that resolves it (grammY's built-in polling is sequential).
    const handle = run(running.bot, { sink: { concurrency: 50 } });
    running.runner = handle;
    void handle.task()?.catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      const code = (error as { error_code?: number } | undefined)?.error_code;
      this.logger.error(`Telegram polling stopped for bot (${running.label}): ${message}`);
      if (this.shuttingDown || code === 401 || code === 409) return;
      const timer = setTimeout(() => {
        if (!this.shuttingDown) {
          this.logger.warn(`Restarting Telegram polling for bot (${running.label})`);
          this.startRunner(running);
        }
      }, 5000);
      timer.unref?.();
    });
  }

  async onApplicationShutdown(): Promise<void> {
    this.shuttingDown = true;
    this.logger.log('Shutting down telegram gateway');
    for (const running of this.bots) {
      await running.runner?.stop().catch(() => undefined);
      running.bot.stop();
    }
    this.redis?.disconnect();
  }
}

@Module({ providers: [GatewayService], exports: [GatewayService] })
export class AppModule {}
