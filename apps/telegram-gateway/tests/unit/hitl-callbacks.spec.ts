import type { Context } from 'grammy';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HitlSuspensionEvent } from '@shared/hitl/protocol';
import { createHitlController, renderHitlCard } from '../../src/hitl/callbacks';
import type { HitlRecord, HitlStore } from '../../src/hitl/store';

class MemoryStore implements HitlStore {
  readonly records = new Map<string, HitlRecord>();
  async save(record: HitlRecord): Promise<void> {
    this.records.set(record.callbackId, record);
  }
  async get(id: string): Promise<HitlRecord | null> {
    return this.records.get(id) ?? null;
  }
  async delete(id: string): Promise<void> {
    this.records.delete(id);
  }
  only(): HitlRecord {
    const [record] = [...this.records.values()];
    if (!record) throw new Error('no record');
    return record;
  }
}

const event = (overrides: Partial<HitlSuspensionEvent> = {}): HitlSuspensionEvent => ({
  suspensionId: 'hitl_1',
  kind: 'confirm',
  prompt: 'Delete the event?',
  summary: 'Validation requise',
  context: [
    { label: 'Action', value: 'Supprimer "Réunion"' },
    { label: 'Calendrier', value: 'Réunions' },
  ],
  threadId: '42:7',
  agentId: 'calendar',
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
  ...overrides,
});

const context = (fromId: string, chatId: string, messageId: number, data: string): Context =>
  ({
    from: { id: Number(fromId) },
    chat: { id: Number(chatId) },
    callbackQuery: { data, message: { message_id: messageId } },
    answerCallbackQuery: vi.fn(async () => true),
    editMessageText: vi.fn(async () => ({})),
  }) as unknown as Context;

const logger = { warn: vi.fn(), error: vi.fn() };

const controllerFor = (store: HitlStore, api: { sendMessage: ReturnType<typeof vi.fn> }) =>
  createHitlController({
    api: api as never,
    store,
    baseUrl: 'http://agent',
    ttlSeconds: 60,
    signForUser: async () => 'user-token',
    logger,
  });

afterEach(() => vi.unstubAllGlobals());

describe('HITL card and callbacks', () => {
  it('renders an escaped structured card in context order', () => {
    const card = renderHitlCard(event());
    expect(card).toContain('<blockquote>');
    expect(card.indexOf('Action')).toBeLessThan(card.indexOf('Calendrier'));
    expect(card).toContain('Supprimer &quot;Réunion&quot;'.replace(/&quot;/g, '"'));
    expect(renderHitlCard(event({ summary: '<script>', prompt: '<b>x</b>' }))).toContain('&lt;script&gt;');
  });

  it('uses a short callback id and resolves after the owner approves', async () => {
    const api = { sendMessage: vi.fn(async (...args: unknown[]) => { void args; return { message_id: 42 }; }) };
    const store = new MemoryStore();
    const fetchMock = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const controller = controllerFor(store, api);

    const pending = controller.present('42', '42:7', '7', event());
    await Promise.resolve();
    const record = store.only();
    expect(record.callbackId.length).toBeLessThanOrEqual(32);
    const markup = api.sendMessage.mock.calls[0]?.[2] as { reply_markup: { inline_keyboard: Array<Array<{ callback_data: string }>> } };
    const callbackData = markup.reply_markup.inline_keyboard.flat().map((button) => button.callback_data);
    expect(callbackData.every((data) => Buffer.byteLength(data, 'utf8') <= 64)).toBe(true);
    expect(callbackData).toContain(`${record.callbackId}:approve`);

    const ctx = context('7', '42', 42, `${record.callbackId}:approve`);
    await expect(controller.handleCallback(ctx)).resolves.toBe(true);
    await expect(pending).resolves.toMatchObject({ decision: 'approve', userId: '7' });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://agent/hitl',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer user-token' }),
      }),
    );
    expect(store.records.size).toBe(0);
  });

  it('refuses another user, chat or message without calling the server', async () => {
    const api = { sendMessage: vi.fn(async (...args: unknown[]) => { void args; return { message_id: 42 }; }) };
    const store = new MemoryStore();
    const fetchMock = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const controller = controllerFor(store, api);

    const pending = controller.present('42', '42:7', '7', event());
    await Promise.resolve();
    const { callbackId } = store.only();

    for (const ctx of [
      context('8', '42', 42, `${callbackId}:approve`),
      context('7', '43', 42, `${callbackId}:approve`),
      context('7', '42', 43, `${callbackId}:approve`),
    ]) {
      await controller.handleCallback(ctx);
      expect(ctx.answerCallbackQuery).toHaveBeenCalledWith(
        expect.objectContaining({ text: expect.stringMatching(/not authorised/i) }),
      );
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store.records.size).toBe(1);

    const owner = context('7', '42', 42, `${callbackId}:deny`);
    await controller.handleCallback(owner);
    await expect(pending).resolves.toMatchObject({ decision: 'deny' });
  });

  it('rejects an expired request', async () => {
    const api = { sendMessage: vi.fn(async (...args: unknown[]) => { void args; return { message_id: 1 }; }) };
    const store = new MemoryStore();
    const controller = controllerFor(store, api);
    const expired = event({ expiresAt: new Date(Date.now() - 1000).toISOString() });
    void controller.present('42', '42:7', '7', expired);
    await Promise.resolve();
    const { callbackId } = store.only();
    const ctx = context('7', '42', 1, `${callbackId}:approve`);
    await controller.handleCallback(ctx);
    expect(ctx.answerCallbackQuery).toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringMatching(/expired/i) }),
    );
    expect(store.records.size).toBe(0);
  });

  it('survives a controller restart through the shared store', async () => {
    const api = { sendMessage: vi.fn(async (...args: unknown[]) => { void args; return { message_id: 42 }; }) };
    const store = new MemoryStore();
    const fetchMock = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const first = controllerFor(store, api);
    void first.present('42', '42:7', '7', event());
    await Promise.resolve();
    const { callbackId } = store.only();

    const restarted = controllerFor(store, api);
    const ctx = context('7', '42', 42, `${callbackId}:approve`);
    await restarted.handleCallback(ctx);
    expect(fetchMock).toHaveBeenCalled();
    expect(store.records.size).toBe(0);
  });

  it('builds a select keyboard with short callback data', async () => {
    const api = { sendMessage: vi.fn(async (...args: unknown[]) => { void args; return { message_id: 42 }; }) };
    const store = new MemoryStore();
    const controller = controllerFor(store, api);
    void controller.present(
      '42',
      '42:7',
      '7',
      event({ kind: 'select', options: ['Alpha', 'Beta'], context: undefined }),
    );
    await Promise.resolve();
    const markup = api.sendMessage.mock.calls[0]?.[2] as { reply_markup: { inline_keyboard: Array<Array<{ text: string; callback_data: string }>> } };
    const buttons = markup.reply_markup.inline_keyboard.flat();
    expect(buttons.map((button) => button.text)).toEqual(['Alpha', 'Beta']);
    expect(buttons[1]?.callback_data).toBe(`${store.only().callbackId}:select:1`);
  });
});
