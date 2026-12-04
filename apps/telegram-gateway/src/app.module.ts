import { Injectable, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import Redis from 'ioredis';
import { createAgUiClient } from './agui/client';
import { AbortRegistry } from './agui/abort-registry';
import { StaticAgentTargetResolver } from './agui/static-agent-resolver';
import { createBot } from './bot/bot';
import { loadConfig } from './config/env';
import type { RedisLike } from './session/redis-core-session-store';
import { RedisCoreSessionStore } from './session/redis-core-session-store';
import { RedisTraceStore } from './trace/redis-trace-store';

type RedisWithExtras = RedisLike & {
  expire(key: string, seconds: number): Promise<number>;
  del(...keys: string[]): Promise<number>;
  disconnect(): void;
};

/** Owns the bot lifecycle and is started by the Nest application context. */
@Injectable()
export class GatewayService implements OnApplicationShutdown {
  private readonly logger = new Logger(GatewayService.name);
  private bot: Awaited<ReturnType<typeof createBot>> | null = null;
  private redis: RedisWithExtras | null = null;

  async start(): Promise<void> {
    const config = loadConfig();
    this.redis = new Redis(config.REDIS_URL) as unknown as RedisWithExtras;
    const session = new RedisCoreSessionStore(this.redis);
    const traces = new RedisTraceStore(this.redis);
    const resolver = new StaticAgentTargetResolver(config);
    const agui = createAgUiClient();
    const aborts = new AbortRegistry();

    this.bot = createBot(config.TELEGRAM_BOT_TOKEN, {
      session,
      traces,
      resolver,
      agui,
      aborts,
      config,
    });

    this.logger.log(`Starting telegram gateway for agent ${config.AGENT_ID}`);
    try {
      await this.bot.start();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Telegram bot failed to start. Check TELEGRAM_BOT_TOKEN (invalid tokens usually return 404 from getMe). Cause: ${message}`,
      );
    }
  }

  async onApplicationShutdown(): Promise<void> {
    this.logger.log('Shutting down telegram gateway');
    await this.bot?.stop();
    this.redis?.disconnect();
  }
}

@Module({ providers: [GatewayService], exports: [GatewayService] })
export class AppModule {}
