import type { UserPreferenceStore } from '@shared/ports/user-preference-store';
import type { RedisLike } from './redis-core-session-store';

type RedisPrefs = Pick<RedisLike, 'get' | 'set'>;

/** Redis-backed `/verbose` preference; no TTL so it survives restarts. */
export class RedisUserPreferenceStore implements UserPreferenceStore {
  constructor(private readonly redis: RedisPrefs) {}

  private key(userId: string): string {
    return `user:${userId}:verbose`;
  }

  async getVerbose(userId: string): Promise<boolean> {
    return (await this.redis.get(this.key(userId))) === '1';
  }

  async setVerbose(userId: string, enabled: boolean): Promise<void> {
    await this.redis.set(this.key(userId), enabled ? '1' : '0');
  }
}
