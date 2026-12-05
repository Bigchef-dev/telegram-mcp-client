import type {
  OutboundDispatchContext,
  OutboundDispatcher,
  OutboundSendResult,
} from '@shared/ports/outbound-dispatcher';
import type { OutboundMessageInstruction } from '@shared/contracts/telegram-outbound';
import type { OutboundSenders } from './grammy-senders';

const isRateLimit = (message: string): boolean => /429|too many requests|flood/i.test(message);

/** Validated outbound instructions routed to native grammY senders. */
export class DefaultOutboundDispatcher implements OutboundDispatcher {
  constructor(private readonly senders: OutboundSenders) {}

  async dispatch(
    instruction: OutboundMessageInstruction,
    ctx: OutboundDispatchContext,
  ): Promise<OutboundSendResult> {
    if (instruction.threadId !== ctx.threadId) {
      return { status: 'rejected', errorCode: 'cross-conversation' };
    }
    try {
      const { messageId, pollId } = await this.senders.send(instruction, ctx.chatId);
      return { status: 'sent', telegramMessageId: messageId, ...(pollId ? { pollId } : {}) };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { status: isRateLimit(message) ? 'throttled' : 'failed', errorCode: message };
    }
  }
}
