/**
 * Main application configuration
 */
import { config } from 'dotenv';
config();

export const appConfig = {
  environment: process.env.NODE_ENV || 'development',
  

  mcp: {
  },
  logging: {
    level: process.env.LOG_LEVEL || 'info'
  },
} as const;

export type AppConfig = typeof appConfig;