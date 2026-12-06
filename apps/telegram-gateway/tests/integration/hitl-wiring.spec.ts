import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Bot } from 'grammy';
import { AbortRegistry } from '../../src/agui/abort-registry';
import { createAgUiClient } from '../../src/agui/client';
import { StaticAgentTargetResolver } from '../../src/agui/static-agent-resolver';
import { createBot } from '../../src/bot/bot';
import type { HitlRecord, HitlStore } from '../../src/hitl/store';
import type { AgentSelectionStore } from '../../src/session/agent-selection-store';
import { MemSessionStore, MemTraceStore, MemUserPreferenceStore, testAgentTarget, testConfig } from '../helpers';
import { TranslationService } from '../../src/i18n';

class MemHitlStore implements HitlStore {
  readonly records = new Map<string, HitlRecord>();
  async save(record: HitlRecord, _ttlSeconds?: number): Promise<void> {
    void _ttlSeconds;
    this.records.set(record.callbackId, record);
  }
  async get(id: string): Promise<HitlRecord | null> {
    return this.records.get(id) ?? null;
  }
  async delete(id: string): Promise<void> {
    this.records.delete(id);
  }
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

interface Harness {
  bot: Bot;
  store: MemHitlStore;
  calls: Array<{ method: string; payload: unknown }>;
}

const buildBot = async (): Promise<Harness> => {
  const config = testConfig('http://127.0.0.1:1/run');
  const translation = await TranslationService.create({ defaultLocale: config.DEFAULT_LOCALE, directory: config.LOCALES_DIR });
  const store = new MemHitlStore();
  const bot = createBot('123456:test-token', {
    session: new MemSessionStore(),
    traces: new MemTraceStore(),
    resolver: new StaticAgentTargetResolver(testAgentTarget(config.AGUI_ENDPOINT)),
    agui: createAgUiClient(),
    aborts: new AbortRegistry(),
    config,
    hitlStore: store,
    selection,
    preferences: new MemUserPreferenceStore(),
    translation,
    signForUser: async () => 'user-token',
  });
  const calls: Array<{ method: string; payload: unknown }> = [];
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload });
    if (method === 'getMe') return { ok: true, result: botInfo } as never;
    if (method === 'sendMessage') {
      return { ok: true, result: { message_id: 42, date: 0, chat: { id: 1, type: 'private' } } } as never;
    }
    return { ok: true, result: true } as never;
  });
  await bot.init();
  return { bot, store, calls };
};

const update = (data: string) =>
  ({
    update_id: 1,
    callback_query: {
      id: 'cb-1',
      from: { id: 7, is_bot: false, first_name: 'User' },
      chat_instance: 'ci',
      data,
      message: { message_id: 42, date: 0, chat: { id: 1, type: 'private' } },
    },
  }) as never;

afterEach(() => vi.unstubAllGlobals());

describe('HITL callback wiring', () => {
  it('answers, posts the decision and clears the keyboard', async () => {
    const harness = await buildBot();
    const callbackId = 'a1b2c3d4e5f6a7b8';
    await harness.store.save(
      {
        callbackId,
        suspensionId: 'hitl-1',
        kind: 'confirm',
        threadId: '1:7',
        chatId: '1',
        userId: '7',
        agentId: 'calendar',
        messageId: 42,
        locale: 'en',
        prompt: 'Confirmer ?',
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
      60,
    );
    const fetchMock = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await harness.bot.handleUpdate(update(`${callbackId}:approve`));

    const methods = harness.calls.map((call) => call.method);
    expect(methods).toContain('answerCallbackQuery');
    expect(methods).toContain('editMessageText');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(harness.store.records.size).toBe(0);
  });

  it('reports an unknown callback id instead of silently ignoring it', async () => {
    const harness = await buildBot();
    await harness.bot.handleUpdate(update('deadbeefdeadbeef:approve'));
    const answer = harness.calls.find((call) => call.method === 'answerCallbackQuery');
    expect(answer?.payload).toMatchObject({ text: expect.stringMatching(/expired/i) });
  });
});
