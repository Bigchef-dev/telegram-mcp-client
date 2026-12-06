import {
  ANSWER_RESERVE_CHARS,
  MAX_MESSAGE_LENGTH,
  STREAM_SAFETY_MARGIN,
  ACTIVITY_MAX_CHARS,
} from '@shared/contracts/telegram-limits';
import { renderActivityBlock, type ActivityStep, type ActivityStatus } from './activity-block';
import { StreamFlusher } from './stream-flusher';
import { chunkTelegramHtml, escapeHtml } from './html';
import { renderTelegramHtmlAst } from './markdown-ast';
import type { Sender } from './sender';
import { getDefaultTranslator, type TranslateFn } from '../i18n';

export interface RendererOptions {
  chatId: string;
  agentName: string;
  sender: Sender;
  debounceMs: number;
  sourceMessageId?: number;
  chatType?: 'private' | 'group' | 'supergroup' | 'channel';
  verbose?: boolean;
  /** Translator for status suffixes and continuation marker. */
  translate?: TranslateFn;
}

export type HeaderState = 'running' | 'success' | 'interrupted' | 'error';

const CURSOR = '▍';

const statusFromLine = (line: string): ActivityStatus => {
  if (line.startsWith('⛔') || line.startsWith('⚠️')) return 'error';
  if (line.startsWith('✅')) return 'done';
  if (line.startsWith('⏳')) return 'pending';
  return 'running';
};

const labelFromLine = (line: string): string =>
  line.replace(/^[^\p{L}\p{N}]*/u, '').replace(/^done\s+/i, 'done').trim() || line;

const retryAfterMs = (error: unknown): number | undefined => {
  const parameters = (error as { parameters?: { retry_after?: unknown } } | undefined)?.parameters;
  const value = Number(parameters?.retry_after);
  return Number.isFinite(value) && value >= 0 ? value * 1000 : undefined;
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const safeTail = (escaped: string, limit: number): string => {
  if (limit <= 0) return '';
  if (escaped.length <= limit) return escaped;
  let start = escaped.length - limit;
  const amp = escaped.lastIndexOf('&', start);
  if (amp !== -1) {
    const semi = escaped.indexOf(';', amp);
    if (semi >= start) start = semi + 1;
  }
  return escaped.slice(start);
};

/** Drives a single evolving Telegram message: header + collapsible activity + streamed body. */
export class TelegramStreamRenderer {
  private messageId: number | null = null;
  private lastRendered: string | null = null;
  private body = '';
  private activity: ActivityStep[] = [];
  private headerState: HeaderState = 'running';
  private readonly flusher: StreamFlusher;
  private editCount = 0;
  private continuations = 0;
  private tailTruncated = false;
  private deletedRecovered = false;
  /** Inline keyboard kept on the evolving message across text edits. */
  private replyMarkup: Record<string, unknown> | undefined;

  constructor(private readonly opts: RendererOptions) {
    this.flusher = new StreamFlusher({
      intervalMs: opts.debounceMs,
      flush: () => this.renderStreaming(),
      onDeleted: () => {
        this.messageId = null;
        this.lastRendered = null;
        this.deletedRecovered = true;
      },
    });
  }

  private extra(): {
    parse_mode: 'HTML';
    link_preview_options: { is_disabled: true };
    reply_markup?: Record<string, unknown>;
  } {
    return {
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...(this.replyMarkup ? { reply_markup: this.replyMarkup } : {}),
    };
  }

  private header(): string {
    const name = escapeHtml(this.opts.agentName);
    const tr = this.opts.translate ?? getDefaultTranslator();
    switch (this.headerState) {
      case 'interrupted':
        return `🛑 <b>${name} (${escapeHtml(tr('renderer-interrupted'))})</b>`;
      case 'error':
        return `⚠️ <b>${name} (${escapeHtml(tr('renderer-error'))})</b>`;
      default:
        return `🤖 <b>${name}</b>`;
    }
  }

  private activityBlock(): string {
    return renderActivityBlock(this.activity, this.opts.verbose ?? false);
  }

  private composeStreamingBody(): string {
    if (this.body.length === 0) return '';
    const headerLength = this.header().length;
    const activityLength = this.activityBlock().length;
    const cursorLength = CURSOR.length;
    const available = Math.max(
      0,
      MAX_MESSAGE_LENGTH - headerLength - activityLength - cursorLength - 4,
    );
    const escaped = escapeHtml(this.body);
    if (escaped.length <= available) return `${escaped}${CURSOR}`;
    this.tailTruncated = true;
    const tailMarker = (this.opts.translate ?? getDefaultTranslator())('renderer-tail');
    const tail = safeTail(escaped, Math.max(0, available - tailMarker.length - 1));
    return `…${tail}${CURSOR}`;
  }

  private compose(firstChunk: string, withCursor = false): string {
    const header = this.header();
    const activity = this.activityBlock();
    const body = firstChunk ? `\n${firstChunk}${withCursor ? CURSOR : ''}` : withCursor ? `\n${CURSOR}` : '';
    return `${header}${activity ? `\n${activity}` : ''}${body}`;
  }

  async start(): Promise<void> {
    if (this.messageId !== null) return;
    const content = this.compose(this.composeStreamingBody(), false);
    const { messageId } = await this.opts.sender.sendMessage(
      this.opts.chatId,
      content,
      this.extra(),
    );
    this.messageId = messageId;
    this.lastRendered = content;
  }

  addActivity(lineOrStep: string | ActivityStep): void {
    if (typeof lineOrStep === 'string') {
      this.activity.push({
        stepId: `step-${this.activity.length}`,
        label: labelFromLine(lineOrStep),
        status: statusFromLine(lineOrStep),
      });
    } else {
      const existing = this.activity.findIndex((step) => step.stepId === lineOrStep.stepId);
      if (existing === -1) this.activity.push(lineOrStep);
      else this.activity[existing] = lineOrStep;
    }
    this.flusher.schedule();
  }

  appendText(delta: string): void {
    this.body += delta;
    this.flusher.schedule();
  }

  setHeaderState(state: HeaderState): void {
    this.headerState = state;
    this.flusher.schedule();
  }

  setVerbose(verbose: boolean): void {
    (this.opts as { verbose?: boolean }).verbose = verbose;
    this.flusher.schedule();
  }

  /** Keeps the inline keyboard attached when the message text is edited. */
  setReplyMarkup(replyMarkup: Record<string, unknown> | undefined): void {
    this.replyMarkup = replyMarkup;
    this.flusher.schedule();
  }

  getReplyMarkup(): Record<string, unknown> | undefined {
    return this.replyMarkup;
  }

  private async renderStreaming(): Promise<void> {
    if (this.messageId === null) await this.start();
    if (this.messageId === null) return;
    const content = this.compose(this.composeStreamingBody(), false);
    if (content === this.lastRendered) return;
    await this.opts.sender.editMessageText(this.opts.chatId, this.messageId, content, this.extra());
    this.editCount += 1;
    this.lastRendered = content;
  }

  /** Final render: AST HTML, first chunk in the evolving message, remainder as ordered replies. */
  async finalize(): Promise<void> {
    this.flusher.cancel();
    const finalHtml = renderTelegramHtmlAst(this.body);
    const overhead = this.compose('').length + 1;
    const firstLimit = Math.max(1, MAX_MESSAGE_LENGTH - overhead);
    const chunks = chunkTelegramHtml(finalHtml, firstLimit);
    const first = chunks[0] ?? '';
    if (this.messageId === null) {
      const content = this.compose(first);
      const { messageId } = await this.opts.sender.sendMessage(
        this.opts.chatId,
        content,
        this.extra(),
      );
      this.messageId = messageId;
      this.lastRendered = content;
    } else {
      const content = this.compose(first);
      if (content !== this.lastRendered) {
        try {
          await this.opts.sender.editMessageText(
            this.opts.chatId,
            this.messageId,
            content,
            this.extra(),
          );
          this.editCount += 1;
          this.lastRendered = content;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (/message is not modified/i.test(message)) {
            // The streamed content already matches the final render.
          } else {
            const wait = retryAfterMs(error);
            if (wait === undefined) throw error;
            await sleep(wait);
            await this.opts.sender.editMessageText(
              this.opts.chatId,
              this.messageId,
              content,
              this.extra(),
            );
          }
          this.editCount += 1;
          this.lastRendered = content;
        }
      }
    }
    for (let i = 1; i < chunks.length; i += 1) {
      const chunk = chunks[i] ?? '';
      if (!chunk) continue;
      await this.opts.sender.sendMessage(this.opts.chatId, chunk, {
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
      });
      this.continuations += 1;
    }
  }

  async stop(): Promise<void> {
    await this.flusher.flush();
  }

  getBody(): string {
    return this.body;
  }

  getActivitySteps(): readonly ActivityStep[] {
    return this.activity;
  }

  getRenderRecord(): {
    edits: number;
    continuations: number;
    tailTruncated: boolean;
    deletedMessageRecovered: boolean;
    finalChunks: number;
  } {
    const finalHtml = renderTelegramHtmlAst(this.body);
    const overhead = this.compose('').length + 1;
    const chunks = chunkTelegramHtml(finalHtml, Math.max(1, MAX_MESSAGE_LENGTH - overhead));
    return {
      edits: this.editCount,
      continuations: this.continuations,
      tailTruncated: this.tailTruncated,
      deletedMessageRecovered: this.deletedRecovered,
      finalChunks: chunks.length,
    };
  }

  hasMessage(): boolean {
    return this.messageId !== null;
  }

  getMessageId(): number | null {
    return this.messageId;
  }

  static limits(): { activityMax: number; answerReserve: number; safetyMargin: number } {
    return {
      activityMax: ACTIVITY_MAX_CHARS,
      answerReserve: ANSWER_RESERVE_CHARS,
      safetyMargin: STREAM_SAFETY_MARGIN,
    };
  }
}

/** Backward-compatible alias used by existing callers/tests. */
export { TelegramStreamRenderer as MessageRenderer };
