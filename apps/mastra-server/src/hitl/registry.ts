import { randomUUID } from 'node:crypto';
import type { HitlDecision, HitlSuspensionKind } from '@shared/hitl/protocol';

interface Pending {
  suspensionId: string;
  kind: HitlSuspensionKind;
  threadId: string;
  userId: string;
  agentId: string;
  expiresAt: number;
  settle(decision: HitlDecision): void;
  timer: NodeJS.Timeout;
}

export interface CreateSuspensionInput {
  kind: HitlSuspensionKind;
  threadId: string;
  userId: string;
  agentId: string;
}

export type CompleteResult = 'ok' | 'unknown' | 'expired';

export interface Suspension {
  suspensionId: string;
  expiresAt: Date;
  decision: Promise<HitlDecision>;
}

/**
 * Pending human validations. In-memory only: after a restart the prompts are
 * gone and any late decision is reported as unknown (the gateway renders
 * "expired"), which is the fail-closed behaviour required by the constitution.
 */
export class HitlRegistry {
  private readonly pending = new Map<string, Pending>();
  private readonly expired = new Set<string>();

  constructor(
    private readonly ttlSeconds: number,
    private readonly onExpire?: (suspension: {
      suspensionId: string;
      kind: HitlSuspensionKind;
      threadId: string;
      agentId: string;
    }) => void,
  ) {}

  create(input: CreateSuspensionInput): Suspension {
    const suspensionId = `hitl_${randomUUID()}`;
    const expiresAt = Date.now() + this.ttlSeconds * 1000;

    let settle!: (decision: HitlDecision) => void;
    const decision = new Promise<HitlDecision>((resolve) => {
      settle = resolve;
    });

    const timer = setTimeout(() => {
      this.pending.delete(suspensionId);
      this.expired.add(suspensionId);
      settle({ suspensionId, decision: 'deny' });
      this.onExpire?.({
        suspensionId,
        kind: input.kind,
        threadId: input.threadId,
        agentId: input.agentId,
      });
    }, this.ttlSeconds * 1000);
    timer.unref?.();

    this.pending.set(suspensionId, { ...input, suspensionId, expiresAt, settle, timer });
    return { suspensionId, expiresAt: new Date(expiresAt), decision };
  }

  owner(suspensionId: string): { userId: string; threadId: string; agentId: string; kind: HitlSuspensionKind } | null {
    const pending = this.pending.get(suspensionId);
    return pending
      ? {
          userId: pending.userId,
          threadId: pending.threadId,
          agentId: pending.agentId,
          kind: pending.kind,
        }
      : null;
  }

  complete(suspensionId: string, decision: HitlDecision): CompleteResult {
    if (this.expired.has(suspensionId)) return 'expired';
    const pending = this.pending.get(suspensionId);
    if (!pending) return 'unknown';
    this.pending.delete(suspensionId);
    clearTimeout(pending.timer);
    pending.settle(decision);
    return 'ok';
  }

  /** Resolves every pending suspension as denied and forgets them. */
  clearAll(reason: HitlDecision['decision'] = 'deny'): void {
    for (const [suspensionId, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.settle({ suspensionId, decision: reason });
    }
    this.pending.clear();
  }

  get size(): number {
    return this.pending.size;
  }
}
