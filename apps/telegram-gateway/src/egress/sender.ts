import type {
  TelegramChatAction,
  TelegramInteractions,
  TelegramSendExtra,
} from '@shared/ports/telegram-interactions';

export type SendExtra = TelegramSendExtra;

/** Gateway-facing Telegram port (same shape as the shared interactions port). */
export type Sender = TelegramInteractions;

export type { TelegramChatAction };
