import type { RunTrace } from '@shared/contracts/run-trace';
import type { TraceStore } from '@shared/ports/trace-store';
import type { RedisLike } from '../session/redis-core-session-store';

const TRACE_TTL_SECONDS = 20 * 60 * 60; // 20 hours
const THREAD_INDEX_MAX = 50;

export class RedisTraceStore implements TraceStore {
  private readonly redis: RedisLike & {
    expire(key: string, seconds: number): Promise<number>;
    lrange(key: string, start: number, stop: number): Promise<string[]>;
    ltrim(key: string, start: number, stop: number): Promise<unknown>;
  };

  constructor(redis: RedisLike & { expire(key: string, seconds: number): Promise<number> }) {
    this.redis = redis as RedisTraceStore['redis'];
  }

  private traceKey(traceId: string): string {
    return `trace:${traceId}`;
  }
  private indexKey(threadId: string): string {
    return `thread:${threadId}:traces`;
  }

  async save(trace: RunTrace): Promise<void> {
    await this.redis.set(this.traceKey(trace.traceId), JSON.stringify(trace));
    await this.redis.expire(this.traceKey(trace.traceId), TRACE_TTL_SECONDS);
    await this.redis.rpush(this.indexKey(trace.threadId), trace.traceId);
    await this.redis.ltrim(this.indexKey(trace.threadId), -THREAD_INDEX_MAX, -1);
  }

  async get(traceId: string): Promise<RunTrace | null> {
    const raw = await this.redis.get(this.traceKey(traceId));
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as RunTrace;
    } catch {
      return null;
    }
  }

  async getLast(threadId: string): Promise<RunTrace | null> {
    const ids = await this.redis.lrange(this.indexKey(threadId), -1, -1);
    const lastId = ids[0];
    if (!lastId) return null;
    return this.get(lastId);
  }
}
