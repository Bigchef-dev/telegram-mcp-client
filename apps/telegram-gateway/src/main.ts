import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { createLogger } from '@shared/logging/logger';
import { AppModule, GatewayService } from './app.module';

async function main(): Promise<void> {
  const logger = createLogger('telegram-gateway');
  const app = await NestFactory.createApplicationContext(AppModule, { bufferLogs: false });
  const gateway = app.get(GatewayService);

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'shutting down');
    await app.close();
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));

  await gateway.start();
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error('Fatal startup error:', message);
  process.exit(1);
});
