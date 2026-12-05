import type { ChatActionRecord, ReactionRecord, RunTraceStatus } from '@shared/contracts/run-trace';
import type { Sender, TelegramChatAction } from '../egress/sender';

export interface FeedbackOptions {
  sender: Sender;
  chatId: string;
  chatType?: 'private' | 'group' | 'supergroup' | 'channel';
  messageId?: number;
  action?: TelegramChatAction;
  reactions?: ReactionRecord[];
  chatActions?: ChatActionRecord[];
}

const RECEIPT = '👀';
const SUCCESS = '✅';
const ERROR = '❌';
const REFRESH_MS = 4_500;

/** Non-blocking receipt/terminal feedback: reactions, chat action and channel skip. */
export class MessageFeedback {
  private timer: ReturnType<typeof setInterval> | undefined;
  private closed = false;

  constructor(private readonly opts: FeedbackOptions) {}

  private get isChannel(): boolean {
    return this.opts.chatType === 'channel';
  }

  private recordReaction(stage: ReactionRecord['stage'], applied: boolean): void {
    this.opts.reactions?.push({ stage, applied });
  }

  async received(): Promise<void> {
    if (this.isChannel) return;
    if (this.opts.messageId !== undefined && this.opts.sender.setMessageReaction) {
      try {
        await this.opts.sender.setMessageReaction(this.opts.chatId, this.opts.messageId, [RECEIPT]);
        this.recordReaction('received', true);
      } catch {
        this.recordReaction('received', false);
      }
    }
    await this.pulse();
    this.timer = setInterval(() => void this.pulse(), REFRESH_MS);
    this.timer.unref?.();
  }

  private async pulse(): Promise<void> {
    if (this.closed || this.isChannel || !this.opts.sender.sendChatAction) return;
    try {
      await this.opts.sender.sendChatAction(this.opts.chatId, this.opts.action ?? 'typing');
      this.opts.chatActions?.push({ action: this.opts.action ?? 'typing', sentAt: new Date().toISOString() });
    } catch {
      // Chat actions are best-effort and must never fail a run.
    }
  }

  async terminal(status: RunTraceStatus): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
    if (this.isChannel) return;
    if (this.opts.messageId === undefined || !this.opts.sender.setMessageReaction) return;
    if (status === 'interrupted') {
      try {
        await this.opts.sender.setMessageReaction(this.opts.chatId, this.opts.messageId, null);
        this.recordReaction('removed', true);
      } catch {
        this.recordReaction('removed', false);
      }
      return;
    }
    const reaction = status === 'success' ? SUCCESS : ERROR;
    try {
      await this.opts.sender.setMessageReaction(this.opts.chatId, this.opts.messageId, [reaction]);
      this.recordReaction(status === 'success' ? 'success' : 'error', true);
    } catch {
      this.recordReaction(status === 'success' ? 'success' : 'error', false);
    }
  }
}
