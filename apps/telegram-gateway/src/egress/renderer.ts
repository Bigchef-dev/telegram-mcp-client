import { Debouncer } from './debouncer';
import { chunkTelegramHtml, escapeHtml, MAX_MESSAGE_LENGTH } from './html';
import { renderTelegramHtml } from './markdown';
import type { Sender } from './sender';

export interface RendererOptions {
  chatId: string;
  agentName: string;
  sender: Sender;
  debounceMs: number;
}

/** Drives a single evolving Telegram message: header + collapsible activity + streamed body. */
export class MessageRenderer {
  private messageId: number | null = null;
  private lastRendered: string | null = null;
  private body = '';
  private readonly activity: string[] = [];
  private readonly debouncer: Debouncer;

  constructor(private readonly opts: RendererOptions) {
    this.debouncer = new Debouncer(opts.debounceMs, () => this.flush());
  }

  private compose(escapedBody: string): string {
    const header = `🤖 <b>${escapeHtml(this.opts.agentName)}</b>`;
    const activity = this.activity.length
      ? `\n<blockquote expandable>${this.activity.map(escapeHtml).join('\n')}</blockquote>`
      : '';
    const body = escapedBody ? `\n${escapedBody}` : '';
    return `${header}${activity}${body}`;
  }

  private firstBodyChunk(): string {
    return chunkTelegramHtml(renderTelegramHtml(this.body))[0] ?? '';
  }

  async start(): Promise<void> {
    if (this.messageId !== null) return;
    const content = this.compose(this.firstBodyChunk());
    const { messageId } = await this.opts.sender.sendMessage(this.opts.chatId, content, {
      parse_mode: 'HTML',
    });
    this.messageId = messageId;
    this.lastRendered = content;
  }

  addActivity(line: string): void {
    this.activity.push(line);
    this.debouncer.schedule();
  }

  appendText(delta: string): void {
    this.body += delta;
    this.debouncer.schedule();
  }

  private async flush(): Promise<void> {
    await this.renderWith(this.firstBodyChunk());
  }

  /** Final render: main message holds the first chunk; continuations carry the rest. */
  async finalize(): Promise<void> {
    this.debouncer.cancel();
    if (this.messageId === null) await this.start();
    const chunks = chunkTelegramHtml(renderTelegramHtml(this.body));
    const first = chunks[0] ?? '';
    if (this.messageId !== null && this.compose(first) !== this.lastRendered) {
      await this.renderWith(first);
    }
    for (let i = 1; i < chunks.length; i += 1) {
      const chunk = chunks[i] ?? '';
      if (chunk.length === 0) continue;
      await this.opts.sender.sendMessage(this.opts.chatId, chunk, { parse_mode: 'HTML' });
    }
  }

  private async renderWith(firstChunk: string): Promise<void> {
    if (this.messageId === null) return;
    const content = this.compose(firstChunk);
    if (content === this.lastRendered) return;
    try {
      await this.opts.sender.editMessageText(this.opts.chatId, this.messageId, content, {
        parse_mode: 'HTML',
      });
      this.lastRendered = content;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/message is not modified/i.test(message)) throw error;
      this.lastRendered = content;
    }
  }

  async stop(): Promise<void> {
    this.debouncer.cancel();
    await this.flush();
  }

  getBody(): string {
    return this.body;
  }

  static maxLength(): number {
    return MAX_MESSAGE_LENGTH;
  }
}
