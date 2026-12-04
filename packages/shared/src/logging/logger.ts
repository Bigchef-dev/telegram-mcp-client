import pino, { type Logger } from 'pino';

export type { Logger };

/** Creates a structured logger that never emits known secret fields. */
export function createLogger(name: string, level: string = process.env.LOG_LEVEL ?? 'info'): Logger {
  return pino({
    name,
    level,
    redact: {
      paths: [
        'headers.authorization',
        '*.authorization',
        '*.apiKey',
        '*.publicKey',
        '*.jwtSecret',
        '*.jwt',
        '*.token',
        '*.secret',
        '*.password',
      ],
      censor: '[REDACTED]',
    },
  });
}
