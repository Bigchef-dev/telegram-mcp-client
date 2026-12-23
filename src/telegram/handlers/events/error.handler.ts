import { Injectable } from '@nestjs/common';
import { Context } from 'telegraf';
import { BaseEventHandler } from './base-event.handler';
import { EventType } from './event.interface';

@Injectable()
export class ErrorEventHandler extends BaseEventHandler {
  getEventType(): string {
    return EventType.ERROR;
  }

  async handle(ctx: Context, error?: Error): Promise<void> {
    try {
      this.logger.error(`Error for ${ctx.updateType}:`, error);
      
      // Optional: notify the user in case of error
      if (ctx.chat) {
        await ctx.reply('❌ Une erreur inattendue s\'est produite. Veuillez réessayer.');
      }
    } catch (handlingError) {
      // Avoid error loops
      this.logger.error('Error while handling error:', handlingError);
    }
  }
}