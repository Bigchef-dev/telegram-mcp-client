import { beforeAll, describe, expect, it } from 'vitest';
import { TranslationService } from '../../src/i18n';
import { createPingCommand } from '../../src/commands/ping';
import type { CommandContext } from '../../src/commands/types';
import { testConfig } from '../helpers';

let svc: TranslationService;
beforeAll(async () => {
  svc = await TranslationService.create({ defaultLocale: 'en', directory: testConfig('http://x').LOCALES_DIR });
});

const pingAs = async (userId: string, clientLanguage: string): Promise<{ locale: string; text: string }> => {
  const locale = svc.resolveLocale({ preference: null, clientLanguage });
  const replies: string[] = [];
  const ctx: CommandContext = {
    chatId: '100',
    userId,
    args: [],
    locale,
    t: svc.bind(locale),
    reply: async (text) => {
      replies.push(text);
    },
    sendJsonFile: async () => undefined,
  };
  await createPingCommand()(ctx);
  return { locale, text: replies[0]! };
};

describe('FR-017 group chats follow the triggering user', () => {
  it('renders each reply in that user language without mixing', async () => {
    const french = await pingAs('7', 'fr');
    const english = await pingAs('8', 'en');
    expect(french.locale).toBe('fr');
    expect(english.locale).toBe('en');
    expect(french.text).toBe(svc.t('fr', 'cmd-ping'));
    expect(english.text).toBe(svc.t('en', 'cmd-ping'));
  });
});
