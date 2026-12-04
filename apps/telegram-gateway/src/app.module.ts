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

type RunningBot = {
  agentId: string;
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
    const agui = createAgUiClient();
    const aborts = new AbortRegistry();

    this.bots = config.AGENT_BOTS.map((binding) => {
      const bot = createBot(binding.botToken, {
        session,
        traces,
        resolver: new StaticAgentTargetResolver({
          agentId: binding.agentId,
          agentName: binding.agentName,
          endpoint: config.AGUI_ENDPOINT,
        }),
        agui,
        aborts,
        config,
      });
      return { agentId: binding.agentId, bot, resolve: () => bot.init() };
    });

    for (const running of this.bots) {
      this.logger.log(`Starting telegram bot for agent ${running.agentId}`);
      await running.resolve();
      try {
        await running.bot.start();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(
          `Telegram bot for agent "${running.agentId}" failed to start. Check its telegram.botToken "${'${VAR}'}" value in the environment (invalid tokens usually return 404 from getMe). Cause: ${message}`,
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
