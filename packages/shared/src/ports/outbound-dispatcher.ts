import type { OutboundMessageInstruction } from '../contracts/telegram-outbound';

export type OutboundSendStatus = 'sent' | 'attached' | 'failed' | 'throttled' | 'rejected';

export interface OutboundSendResult {
  status: OutboundSendStatus;
  telegramMessageId?: number;
  pollId?: string;
  errorCode?: string;
}

export interface OutboundDispatchContext {
  /** Conversation the turn originated from; sends are bound to it. */
  threadId: string;
  chatId: string;
}

/** Sends a validated outbound instruction as a native Telegram message. */
export interface OutboundDispatcher {
  dispatch(
    instruction: OutboundMessageInstruction,
    ctx: OutboundDispatchContext,
  ): Promise<OutboundSendResult>;
}
