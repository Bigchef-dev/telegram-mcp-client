import { Injectable, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import Redis from 'ioredis';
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
import { RedisTraceStore } from './trace/redis-trace-store';

type RedisWithExtras = RedisLike & {
  expire(key: string, seconds: number): Promise<number>;
  del(...keys: string[]): Promise<number>;
  disconnect(): void;
};

type RunningBot = {
  label: string;
  bot: ReturnType<typeof createBot>;
  resolve: () => Promise<void>;
};

/** Owns the bot lifecycles and is started by the Nest application context. */
@Injectable()
export class GatewayService implements OnApplicationShutdown {
  private readonly logger = new Logger(GatewayService.name);
  private bots: RunningBot[] = [];
  private redis: RedisWithExtras | null = null;

  async start(): Promise<void> {
    const config = loadConfig();
    this.redis = new Redis(config.REDIS_URL) as unknown as RedisWithExtras;
    const session = new RedisCoreSessionStore(this.redis);
    const traces = new RedisTraceStore(this.redis);
    const selection = new RedisAgentSelectionStore(this.redis);
    const hitlStore = new RedisHitlStore(this.redis);
    const agui = createAgUiClient();
    const aborts = new AbortRegistry();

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
        signForUser: (userId, chatId) => resolver.signFor(userId, chatId),
      });
      return { label: spec.label, bot, resolve: () => bot.init() };
    });

    for (const running of this.bots) {
      this.logger.log(`Starting telegram bot (${running.label})`);
      await running.resolve();
      try {
        await running.bot.start();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(
          `Telegram bot "${running.label}" failed to start. Check its botToken "${'${VAR}'}" value in the environment (invalid tokens usually return 404 from getMe). Cause: ${message}`,
        );
      }
    }
  }

  async onApplicationShutdown(): Promise<void> {
    this.logger.log('Shutting down telegram gateway');
    for (const running of this.bots) {
      await running.bot.stop();
    }
    this.redis?.disconnect();
  }
}

@Module({ providers: [GatewayService], exports: [GatewayService] })
export class AppModule {}
