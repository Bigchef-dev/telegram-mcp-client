import { beforeAll, describe, expect, it } from 'vitest';
import { TranslationService } from '../../src/i18n';
import { RedisUserPreferenceStore } from '../../src/session/redis-user-preference-store';
import { testConfig } from '../helpers';

const fakeRedis = () => {
  const map = new Map<string, string>();
  return {
    async get(key: string) {
      return map.get(key) ?? null;
    },
    async set(key: string, value: string) {
      map.set(key, value);
      return 'OK';
    },
  };
};

let svc: TranslationService;
beforeAll(async () => {
  svc = await TranslationService.create({ defaultLocale: 'en', directory: testConfig('http://x').LOCALES_DIR });
});

describe('explicit language preference overrides client language and survives restart', () => {
  it('applies the stored choice over the client language across service instances', async () => {
    const redis = fakeRedis();
    await new RedisUserPreferenceStore(redis as never).setLanguage('7', 'fr');

    // Simulate a restart: brand-new store and service instances over the same Redis.
    const restartedStore = new RedisUserPreferenceStore(redis as never);
    const restarted = await TranslationService.create({
      defaultLocale: 'en',
      directory: testConfig('http://x').LOCALES_DIR,
    });
    const locale = restarted.resolveLocale({
      preference: await restartedStore.getLanguage('7'),
      clientLanguage: 'en',
    });
    expect(locale).toBe('fr');
    expect(restarted.t(locale, 'cmd-ping')).toBe(svc.t('fr', 'cmd-ping'));
  });
});
