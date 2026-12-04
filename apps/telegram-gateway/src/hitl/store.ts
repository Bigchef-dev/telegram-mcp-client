import type { HitlSuspensionKind } from '@shared/hitl/protocol';
import type { RedisLike } from '../session/redis-core-session-store';

export interface HitlRecord {
  suspensionId: string;
  kind: HitlSuspensionKind;
  threadId: string;
  chatId: string;
  userId: string;
  agentId: string;
  messageId: number;
  prompt: string;
  options?: string[];
  createdAt: string;
  expiresAt: string;
}

export interface HitlStore {
  save(record: HitlRecord, ttlSeconds: number): Promise<void>;
  get(suspensionId: string): Promise<HitlRecord | null>;
  delete(suspensionId: string): Promise<void>;
}

type RedisHitl = Pick<RedisLike, 'set' | 'get' | 'del'>;

/** `hitl:{suspensionId}` correlation, surviving restarts (Constitution IV). */
export class RedisHitlStore implements HitlStore {
  constructor(private readonly redis: RedisHitl) {}

  async save(record: HitlRecord, ttlSeconds: number): Promise<void> {
    await this.redis.set(`hitl:${record.suspensionId}`, JSON.stringify(record), 'EX', ttlSeconds);
  }

  async get(suspensionId: string): Promise<HitlRecord | null> {
    const raw = await this.redis.get(`hitl:${suspensionId}`);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as HitlRecord;
    } catch {
      return null;
    }
  }

  async delete(suspensionId: string): Promise<void> {
    await this.redis.del(`hitl:${suspensionId}`);
  }
}
