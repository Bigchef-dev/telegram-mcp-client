import { describe, expect, it } from 'vitest';
import { RedisUserPreferenceStore } from '../../src/session/redis-user-preference-store';

const fakeRedis = () => {
  const store = new Map<string, string>();
  const ttl: string[] = [];
  return {
    store,
    ttl,
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async set(key: string, value: string) {
      store.set(key, value);
      return 'OK';
    },
  };
};

describe('RedisUserPreferenceStore language preference', () => {
  it('returns null when unset and persists the chosen locale without TTL', async () => {
    const redis = fakeRedis();
    const store = new RedisUserPreferenceStore(redis as never);
    expect(await store.getLanguage('7')).toBeNull();
    await store.setLanguage('7', 'fr');
    expect(await store.getLanguage('7')).toBe('fr');
    expect(redis.store.get('user:7:language')).toBe('fr');
  });
});
