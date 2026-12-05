import type { Sender } from '../egress/sender';

export interface UrlButton {
  label: string;
  url: string;
}

const MAX_ROWS = 8;

/** Keyboard rows for the URL buttons attached to the evolving answer. */
export class UrlButtonQueue {
  private readonly buttons: UrlButton[] = [];

  push(button: UrlButton): void {
    this.buttons.push(button);
  }

  get size(): number {
    return this.buttons.length;
  }

  /** Full inline keyboard (capped rows); the whole markup is replaced on each attach. */
  markup(): Record<string, unknown> | undefined {
    if (this.buttons.length === 0) return undefined;
    return {
      inline_keyboard: this.buttons
        .slice(0, MAX_ROWS)
        .map((button) => [{ text: button.label, url: button.url }]),
    };
  }

  async flush(sender: Sender, chatId: string, messageId: number): Promise<boolean> {
    const markup = this.markup();
    if (!markup || !sender.editMessageReplyMarkup) return false;
    await sender.editMessageReplyMarkup(chatId, messageId, markup);
    return true;
  }
}
