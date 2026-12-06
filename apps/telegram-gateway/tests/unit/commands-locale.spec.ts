import { beforeAll, describe, expect, it } from 'vitest';
import { TranslationService } from '../../src/i18n';
import { createStartCommand } from '../../src/commands/start';
import { createHelpCommand } from '../../src/commands/help';
import { createPingCommand } from '../../src/commands/ping';
import type { CommandContext } from '../../src/commands/types';
import { testConfig } from '../helpers';

let svc: TranslationService;

beforeAll(async () => {
  svc = await TranslationService.create({ defaultLocale: 'en', directory: testConfig('http://x').LOCALES_DIR });
});

const ctxFor = (locale: string, replies: string[]): CommandContext => ({
  chatId: '1',
  userId: '7',
  args: [],
  locale,
  t: svc.bind(locale),
  reply: async (text) => {
    replies.push(text);
  },
  sendJsonFile: async () => undefined,
});

describe('simple commands render in the resolved locale', () => {
  it.each(['en', 'fr'])('start/help/ping in %s', async (locale) => {
    const replies: string[] = [];
    await createStartCommand()(ctxFor(locale, replies));
    await createHelpCommand()(ctxFor(locale, replies));
    await createPingCommand()(ctxFor(locale, replies));
    expect(replies[0]).toBe(svc.t(locale, 'cmd-start'));
    expect(replies[1]).toBe(svc.t(locale, 'cmd-help'));
    expect(replies[2]).toBe(svc.t(locale, 'cmd-ping'));
  });
});
