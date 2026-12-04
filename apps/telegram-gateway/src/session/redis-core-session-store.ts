import jsonpatch, { type Operation } from 'fast-json-patch';
import type { CoreSessionStore, SessionMessage } from '@shared/ports/core-session-store';

/** Minimal subset of the ioredis client used by the store (eases testing). */
export interface RedisLike {
  set(key: string, value: string, ...args: Array<string | number>): Promise<string | null>;
  eval(script: string, numKeys: number, ...args: Array<string | number>): Promise<unknown>;
  rpush(key: string, ...values: string[]): Promise<number>;
  lrange(key: string, start: number, stop: number): Promise<string[]>;
  ltrim(key: string, start: number, stop: number): Promise<unknown>;
  get(key: string): Promise<string | null>;
  expire(key: string, seconds: number): Promise<number>;
  del(...keys: string[]): Promise<number>;
}

const RELEASE_LUA = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1])
else
  return 0
end`;

export class RedisCoreSessionStore implements CoreSessionStore {
  constructor(private readonly redis: RedisLike) {}

  private lockKey(threadId: string): string {
    return `thread:${threadId}:lock`;
  }
  private historyKey(threadId: string): string {
    return `thread:${threadId}:history`;
  }
  private stateKey(threadId: string): string {
    return `thread:${threadId}:state`;
  }

  async acquireLock(threadId: string, ownerRunId: string, ttlMs: number): Promise<boolean> {
    const res = await this.redis.set(this.lockKey(threadId), ownerRunId, 'PX', ttlMs, 'NX');
    return res === 'OK';
  }

  async releaseLock(threadId: string, ownerRunId: string): Promise<void> {
    await this.redis.eval(RELEASE_LUA, 1, this.lockKey(threadId), ownerRunId);
  }

  async forceReleaseLock(threadId: string): Promise<void> {
    await this.redis.del(this.lockKey(threadId));
  }

  async getHistory(threadId: string, limit: number): Promise<SessionMessage[]> {
    const raw = await this.redis.lrange(this.historyKey(threadId), -limit, -1);
    return raw.flatMap((entry) => {
      try {
        return [JSON.parse(entry) as SessionMessage];
      } catch {
        return [];
      }
    });
  }

  async appendMessages(threadId: string, messages: SessionMessage[]): Promise<void> {
    if (messages.length === 0) return;
    const key = this.historyKey(threadId);
    await this.redis.rpush(key, ...messages.map((m) => JSON.stringify(m)));
    await this.redis.ltrim(key, -100, -1);
  }

  async clearThread(threadId: string): Promise<void> {
    await this.redis.del(this.historyKey(threadId), this.stateKey(threadId));
  }

  async getState(threadId: string): Promise<unknown | null> {
    const raw = await this.redis.get(this.stateKey(threadId));
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }

  async applyStateDelta(threadId: string, delta: unknown): Promise<unknown> {
    const current = (await this.getState(threadId)) ?? {};
    const patch = Array.isArray(delta) ? (delta as Operation[]) : [];
    const next = jsonpatch.applyPatch(structuredClone(current), patch, true, false).newDocument;
    await this.redis.set(this.stateKey(threadId), JSON.stringify(next));
    return next;
  }
}
