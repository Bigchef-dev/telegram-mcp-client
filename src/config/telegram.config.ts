import { config } from 'dotenv';
config();

/**
 * Specific configuration for the Telegram service
 */
export const telegramConfig = {
  // Bot configuration
  bot: {
    token: process.env.TELEGRAM_BOT_TOKEN
 },

  // Messages configuration
  messages: {
    maxLength: 4096,
  }
} as const;

export type TelegramConfig = typeof telegramConfig;