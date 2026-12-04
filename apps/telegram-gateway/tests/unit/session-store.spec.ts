import { describe, expect, it } from 'vitest';
import { RedisCoreSessionStore, type RedisLike } from '../../src/session/redis-core-session-store';

/** Minimal in-memory RedisLike used to exercise the store without a dependency. */
class FakeRedis implements RedisLike {
  private readonly values = new Map<string, string>();
  private readonly lists = new Map<string, string[]>();

  async set(key: string, value: string, ...args: Array<string | number>): Promise<string | null> {
    const nx = args.includes('NX');
    if (nx && this.values.has(key)) return null;
    this.values.set(key, value);
    return 'OK';
  }
  async eval(_script: string, _numKeys: number, ...args: Array<string | number>): Promise<unknown> {
    const [key, owner] = args.map(String);
    if (key && this.values.get(key) === owner) {
      this.values.delete(key);
      return 1;
    }
    return 0;
  }
  async rpush(key: string, ...values: string[]): Promise<number> {
    const list = this.lists.get(key) ?? [];
    list.push(...values);
    this.lists.set(key, list);
    return list.length;
  }
  async lrange(key: string, start: number, stop: number): Promise<string[]> {
    const list = this.lists.get(key) ?? [];
    const end = stop < 0 ? list.length + stop + 1 : stop + 1;
    return list.slice(start < 0 ? Math.max(0, list.length + start) : start, end);
  }
  async ltrim(key: string, start: number, stop: number): Promise<unknown> {
    const list = this.lists.get(key) ?? [];
    const end = stop < 0 ? list.length + stop + 1 : stop + 1;
    this.lists.set(key, list.slice(start, end));
    return 'OK';
  }
  async get(key: string): Promise<string | null> {
    return this.values.get(key) ?? null;
  }
  async expire(): Promise<number> {
    return 1;
  }
  async del(...keys: string[]): Promise<number> {
    let removed = 0;
    for (const key of keys) {
      if (this.values.delete(key)) removed += 1;
      if (this.lists.delete(key)) removed += 1;
    }
    return removed;
  }
}

const make = (): RedisCoreSessionStore => new RedisCoreSessionStore(new FakeRedis());

describe('RedisCoreSessionStore', () => {
  it('enforces lock ownership', async () => {
    const store = make();
    expect(await store.acquireLock('1:2', 'a', 1000)).toBe(true);
    expect(await store.acquireLock('1:2', 'b', 1000)).toBe(false);
    await store.releaseLock('1:2', 'b');
    expect(await store.acquireLock('1:2', 'b', 1000)).toBe(false);
    await store.releaseLock('1:2', 'a');
    expect(await store.acquireLock('1:2', 'b', 1000)).toBe(true);
  });

  it('appends and reads history', async () => {
    const store = make();
    await store.appendMessages('1:2', [
      { role: 'user', content: 'hi', timestamp: new Date().toISOString() },
    ]);
    const history = await store.getHistory('1:2', 20);
    expect(history[0]?.content).toBe('hi');
  });

  it('applies state deltas', async () => {
    const store = make();
    const next = await store.applyStateDelta('1:2', [{ op: 'add', path: '/x', value: 1 }]);
    expect(next).toEqual({ x: 1 });
  });

  it('clears history and state for a thread', async () => {
    const store = make();
    await store.appendMessages('1:2', [
      { role: 'user', content: 'hi', timestamp: new Date().toISOString() },
    ]);
    await store.applyStateDelta('1:2', [{ op: 'add', path: '/x', value: 1 }]);
    await store.clearThread('1:2');
    expect(await store.getHistory('1:2', 20)).toEqual([]);
    expect(await store.getState('1:2')).toBeNull();
  });
});
