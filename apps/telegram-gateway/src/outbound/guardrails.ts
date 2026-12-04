import type { OutboundMessageInstruction } from '@shared/contracts/telegram-outbound';

export interface GuardrailOptions {
  /** Conversation the run originated from. */
  threadId: string;
  maxPerTurn: number;
  paidMediaEnabled: boolean;
}

export type GuardrailDecision =
  | { ok: true }
  | { ok: false; reason: string; ignored?: boolean };

/** Enforces conversation binding, anti-flood budget, idempotency and gated kinds. */
export class OutboundGuardrails {
  private count = 0;
  private readonly seen = new Set<string>();

  constructor(private readonly opts: GuardrailOptions) {}

  check(instruction: OutboundMessageInstruction): GuardrailDecision {
    if (instruction.threadId !== this.opts.threadId) {
      return { ok: false, reason: 'Outbound send to a foreign conversation was rejected.' };
    }
    if (this.seen.has(instruction.instructionId)) {
      return { ok: false, reason: 'Duplicate instruction ignored.', ignored: true };
    }
    if (instruction.kind === 'paid_media' && !this.opts.paidMediaEnabled) {
      return { ok: false, reason: 'Paid media is disabled.' };
    }
    if (instruction.kind === 'poll' && instruction.poll.questionMedia) {
      return {
        ok: false,
        reason: 'Poll media attachments are not supported by the current Telegram Bot API.',
      };
    }
    if (this.count >= this.opts.maxPerTurn) {
      return { ok: false, reason: 'Too many messages sent this turn.' };
    }
    return { ok: true };
  }

  markAccepted(instructionId: string): void {
    this.seen.add(instructionId);
    this.count += 1;
  }
}
