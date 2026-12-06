import { beforeAll, describe, expect, it } from 'vitest';
import { TranslationService } from '../../src/i18n';
import { createStartCommand } from '../../src/commands/start';
import type { CommandContext } from '../../src/commands/types';
import { testConfig } from '../helpers';

let svc: TranslationService;
beforeAll(async () => {
  svc = await TranslationService.create({ defaultLocale: 'en', directory: testConfig('http://x').LOCALES_DIR });
});

const renderStart = async (clientLanguage: string | undefined): Promise<string> => {
  const locale = svc.resolveLocale({ clientLanguage });
  const replies: string[] = [];
  const ctx: CommandContext = {
    chatId: '1',
    userId: '7',
    args: [],
    locale,
    t: svc.bind(locale),
    reply: async (text) => {
      replies.push(text);
    },
    sendJsonFile: async () => undefined,
  };
  await createStartCommand()(ctx);
  return replies[0]!;
};

describe('US1 automatic language', () => {
  it('renders in French, English and the default for an unsupported language', async () => {
    expect(await renderStart('fr')).toBe(svc.t('fr', 'cmd-start'));
    expect(await renderStart('en')).toBe(svc.t('en', 'cmd-start'));
    expect(await renderStart('de')).toBe(svc.t('en', 'cmd-start'));
  });

  it('reflects a client-language change on the next interaction', async () => {
    expect(await renderStart('fr')).toBe(svc.t('fr', 'cmd-start'));
    expect(await renderStart('en')).toBe(svc.t('en', 'cmd-start'));
  });
});
