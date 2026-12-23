import { Injectable, Logger } from '@nestjs/common';
import { Context } from 'telegraf';
import { ICommandHandler, CommandMetadata } from './command.interface';

/**
 * Abstract base class for all command handlers
 */
@Injectable()
export abstract class BaseCommandHandler implements ICommandHandler {
  protected readonly logger = new Logger(this.constructor.name);

  /**
   * Command metadata
   */
  public readonly abstract metadata: CommandMetadata;

  /**
   * Returns the command name
   */
  getCommandName(): string {
    return this.metadata.name;
  }

  /**
   * Returns the command description
   */
  getDescription(): string {
    return this.metadata.description;
  }

  /**
   * Returns the complete metadata
   */
  getMetadata(): CommandMetadata {
    return this.metadata;
  }

  /**
   * Checks whether the user can execute this command
   */
  protected canExecute(ctx: Context): boolean {
    // For now, all commands are accessible
    // Can be extended to handle admin permissions
    return true;
  }

  /**
   * Handles command errors
   */
  protected async handleError(ctx: Context, error: Error): Promise<void> {
    this.logger.error(`Error in command ${this.getCommandName()}:`, error);
    await ctx.reply('❌ Une erreur est survenue lors de l\'exécution de la commande.');
  }

  /**
   * Abstract method to implement for each command
   */
  abstract execute(ctx: Context): Promise<void>;
}