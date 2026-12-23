import { Injectable } from '@nestjs/common';
import { Context } from 'telegraf';

@Injectable()
export class TelegramReplyService {
  /**
   * Transforms Markdown formatting (** to *, then * to _)
   */
  private transformMarkdown(text: string): string {
    // First transform ** into *
    let transformedText = text.replace(/\*\*/g, '*');
    
    // Then transform the remaining * into _
    transformedText = transformedText.replace(/\*/g, '_');
    
    return transformedText;
  }

  /**
   * Global function to send a formatted reply after AI processing
   */
  public async sendFormattedReply(ctx: Context, text: string): Promise<void> {
    const formattedText = this.transformMarkdown(text);
    await ctx.reply(formattedText, { parse_mode: 'Markdown' });
  }

  /**
   * Sends a reply with a typing action
   */
  async sendTypingReply(ctx: Context, text: string): Promise<void> {
    await ctx.sendChatAction('typing');
    await this.sendFormattedReply(ctx, text);
  }

  /**
   * Sends a formatted error reply
   */
  async sendErrorReply(ctx: Context, error: string): Promise<void> {
    const errorMessage = `❌ *Erreur:* ${error}`;
    await this.sendFormattedReply(ctx, errorMessage);
  }
}