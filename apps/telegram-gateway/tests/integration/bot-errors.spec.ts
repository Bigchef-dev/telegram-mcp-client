import { describe, expect, it } from 'vitest';
import { HttpError, type Bot } from 'grammy';
import { AbortRegistry } from '../../src/agui/abort-registry';
import { createAgUiClient } from '../../src/agui/client';
import { StaticAgentTargetResolver } from '../../src/agui/static-agent-resolver';
import { createBot } from '../../src/bot/bot';
import type { HitlRecord, HitlStore } from '../../src/hitl/store';
import type { AgentSelectionStore } from '../../src/session/agent-selection-store';
import { MemSessionStore, MemTraceStore, MemUserPreferenceStore, testAgentTarget, testConfig } from '../helpers';
import { TranslationService } from '../../src/i18n';

class MemHitlStore implements HitlStore {
  async save(): Promise<void> {}
  async get(): Promise<HitlRecord | null> {
    return null;
  }
  async delete(): Promise<void> {}
}

const selection: AgentSelectionStore = {
  async get() {
    return null;
  },
  async set() {},
  async clear() {},
};

const botInfo = {
  id: 42,
  is_bot: true,
  first_name: 'Bot',
  username: 'bot',
  can_join_groups: true,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
  can_connect_to_business: false,
  has_main_web_app: false,
};

class FailingHistoryStore extends MemSessionStore {
  constructor(private readonly error: Error) {
    super();
  }
  override async getHistory(): Promise<never> {
    throw this.error;
  }
}

const buildBot = async (
  session: MemSessionStore,
  options: { failGetFile?: boolean } = {},
): Promise<{ bot: Bot; calls: Array<{ method: string; payload: unknown }> }> => {
  const config = testConfig('http://127.0.0.1:1/run');
  const translation = await TranslationService.create({
    defaultLocale: config.DEFAULT_LOCALE,
    directory: config.LOCALES_DIR,
  });
  const bot = createBot('123456:test-token', {
    session,
    traces: new MemTraceStore(),
    resolver: new StaticAgentTargetResolver(testAgentTarget(config.AGUI_ENDPOINT)),
    agui: createAgUiClient(),
    aborts: new AbortRegistry(),
    config,
    hitlStore: new MemHitlStore(),
    selection,
    preferences: new MemUserPreferenceStore(),
    translation,
    signForUser: async () => 'user-token',
  });
  const calls: Array<{ method: string; payload: unknown }> = [];
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload });
    if (method === 'getMe') return { ok: true, result: botInfo } as never;
    if (method === 'getFile' && options.failGetFile) {
      return { ok: false, error_code: 502, description: 'Bad Gateway', parameters: {} } as never;
    }
    if (method === 'sendMessage') {
      return { ok: true, result: { message_id: 42, date: 0, chat: { id: 1, type: 'private' } } } as never;
    }
    return { ok: true, result: true } as never;
  });
  await bot.init();
  return { bot, calls };
};

const commandUpdate = (text: string, languageCode = 'fr') =>
  ({
    update_id: 1,
    message: {
      message_id: 10,
      date: 0,
      chat: { id: 42, type: 'private' },
      from: { id: 7, is_bot: false, first_name: 'User', language_code: languageCode },
      text,
      entities: [{ type: 'bot_command', offset: 0, length: text.split(' ')[0]!.length }],
    },
  }) as never;

const photoUpdate = (languageCode = 'fr') =>
  ({
    update_id: 2,
    message: {
      message_id: 11,
      date: 0,
      chat: { id: 42, type: 'private' },
      from: { id: 7, is_bot: false, first_name: 'User', language_code: languageCode },
      photo: [{ file_id: 'small', width: 90, height: 90 }, { file_id: 'large', width: 800, height: 800 }],
    },
  }) as never;

/** Mirrors the grammY runner: handleUpdate throws BotError, the sink routes it to bot.errorHandler. */
const dispatch = async (bot: Bot, update: never): Promise<void> => {
  try {
    await bot.handleUpdate(update);
  } catch (error) {
    await bot.errorHandler(error as never);
  }
};

describe('bot.catch error handling', () => {
  it('replies with the translated generic message for unexpected errors', async () => {
    const { bot, calls } = await buildBot(new FailingHistoryStore(new Error('boom')));
    await dispatch(bot, commandUpdate('/memory', 'fr'));
    const sent = calls.filter((c) => c.method === 'sendMessage');
    expect(sent).toHaveLength(1);
    expect((sent[0]!.payload as { text: string }).text).toBe(
      "❌ Une erreur inattendue s'est produite. Veuillez réessayer.",
    );
  });

  it('does not reply with the generic message for Telegram transport errors', async () => {
    const transport = new HttpError("Network request for 'sendMessage' failed!", new Error('ETIMEDOUT'));
    const { bot, calls } = await buildBot(new FailingHistoryStore(transport));
    await dispatch(bot, commandUpdate('/memory', 'fr'));
    expect(calls.filter((c) => c.method === 'sendMessage')).toHaveLength(0);
  });

  it('replies with a media notice when a file download fails', async () => {
    const { bot, calls } = await buildBot(new MemSessionStore(), { failGetFile: true });
    await dispatch(bot, photoUpdate('fr'));
    const sent = calls.filter((c) => c.method === 'sendMessage');
    expect(sent).toHaveLength(1);
    expect((sent[0]!.payload as { text: string }).text).toContain("Je n'ai pas pu télécharger ce fichier");
  });
});
