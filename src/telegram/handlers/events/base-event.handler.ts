import { Injectable, Logger } from '@nestjs/common';
import { Context } from 'telegraf';
import { IEventHandler } from './event.interface';

/**
 * Abstract base class for all event handlers
 */
@Injectable()
export abstract class BaseEventHandler implements IEventHandler {
  protected readonly logger = new Logger(this.constructor.name);

  /**
   * Event type handled by this handler
   */
  abstract getEventType(): string;

  /**
   * Handles event errors
   */
  protected async handleError(ctx: Context, error: Error): Promise<void> {
    this.logger.error(`Error in event handler ${this.getEventType()}:`, error);
    ctx.reply('Une erreur est survenue lors du traitement de votre demande. Veuillez réessayer plus tard.');
  }

  /**
   * Abstract method to implement for each event type
   */
  abstract handle(ctx: Context, error?: Error): Promise<void>;
}