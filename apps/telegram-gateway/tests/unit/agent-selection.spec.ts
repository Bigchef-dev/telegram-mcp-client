import { describe, expect, it } from 'vitest';
import { RedisAgentSelectionStore } from '../../src/session/agent-selection-store';

class FakeRedis {
  private readonly values = new Map<string, string>();
  async set(key: string, value: string): Promise<'OK'> {
    this.values.set(key, value);
    return 'OK';
  }
  async get(key: string): Promise<string | null> {
    return this.values.get(key) ?? null;
  }
  async del(...keys: string[]): Promise<number> {
    let removed = 0;
    for (const key of keys) if (this.values.delete(key)) removed += 1;
    return removed;
  }
}

describe('agent selection store', () => {
  it('stores the selected agent per thread', async () => {
    const store = new RedisAgentSelectionStore(new FakeRedis());
    expect(await store.get('1:2')).toBeNull();
    await store.set('1:2', 'agent-ops', '2');
    expect(await store.get('1:2')).toBe('agent-ops');
    expect(await store.get('3:4')).toBeNull();
    await store.clear('1:2');
    expect(await store.get('1:2')).toBeNull();
  });
});
