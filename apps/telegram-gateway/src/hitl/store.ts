import type { HitlContextEntry, HitlSuspensionKind } from '@shared/hitl/protocol';
import type { RedisLike } from '../session/redis-core-session-store';

export interface HitlRecord {
  /** Short opaque id used in callback_data (≤64 bytes with the action). */
  callbackId: string;
  suspensionId: string;
  kind: HitlSuspensionKind;
  threadId: string;
  chatId: string;
  userId: string;
  agentId: string;
  messageId: number;
  /** Locale resolved for the initiating user when the prompt was sent. */
  locale: string;
  prompt: string;
  summary?: string;
  context?: HitlContextEntry[];
  options?: string[];
  createdAt: string;
  expiresAt: string;
}

export interface HitlStore {
  save(record: HitlRecord, ttlSeconds: number): Promise<void>;
  get(callbackId: string): Promise<HitlRecord | null>;
  delete(callbackId: string): Promise<void>;
}

type RedisHitl = Pick<RedisLike, 'set' | 'get' | 'del'>;

/** `hitl:{callbackId}` correlation, surviving restarts (Constitution IV). */
export class RedisHitlStore implements HitlStore {
  constructor(private readonly redis: RedisHitl) {}

  async save(record: HitlRecord, ttlSeconds: number): Promise<void> {
    await this.redis.set(`hitl:${record.callbackId}`, JSON.stringify(record), 'EX', ttlSeconds);
  }

  async get(callbackId: string): Promise<HitlRecord | null> {
    const raw = await this.redis.get(`hitl:${callbackId}`);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as HitlRecord;
    } catch {
      return null;
    }
  }

  async delete(callbackId: string): Promise<void> {
    await this.redis.del(`hitl:${callbackId}`);
  }
}
