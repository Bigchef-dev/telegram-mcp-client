import { Context } from 'telegraf';

/**
 * Interface for Telegram command handlers
 */
export interface ICommandHandler {
  /**
   * Command name (without the /)
   */
  getCommandName(): string;

  /**
   * Command description for help
   */
  getDescription(): string;

  /**
   * Executes the command
   * @param ctx Telegraf context
   */
  execute(ctx: Context): Promise<void>;
}

/**
 * Command metadata
 */
export interface CommandMetadata {
  name: string;
  description: string;
  aliases?: string[];
  adminOnly?: boolean;
}