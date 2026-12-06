import type { TranslateFn } from '../i18n';

export interface CommandContext {
  chatId: string;
  userId: string;
  args: string[];
  chatType?: 'private' | 'group' | 'supergroup' | 'channel';
  /** Locale resolved for the command sender. */
  locale: string;
  /** Translator bound to `locale`. */
  t: TranslateFn;
  reply(text: string): Promise<void>;
  replyWithMarkup?(text: string, replyMarkup: Record<string, unknown>): Promise<void>;
  sendJsonFile(filename: string, data: unknown): Promise<void>;
}

export type CommandHandler = (ctx: CommandContext) => Promise<void>;

export const threadIdOf = (ctx: { chatId: string; userId: string }): string =>
  `${ctx.chatId}:${ctx.userId}`;
