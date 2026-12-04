import type { Context } from 'grammy';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HitlSuspensionEvent } from '@shared/hitl/protocol';
import { createHitlController } from '../../src/hitl/callbacks';
import type { HitlRecord, HitlStore } from '../../src/hitl/store';

class MemoryStore implements HitlStore {
  readonly records = new Map<string, HitlRecord>();
  async save(record: HitlRecord): Promise<void> {
    this.records.set(record.suspensionId, record);
  }
  async get(id: string): Promise<HitlRecord | null> {
    return this.records.get(id) ?? null;
  }
  async delete(id: string): Promise<void> {
    this.records.delete(id);
  }
}

const event: HitlSuspensionEvent = {
  suspensionId: 'hitl_1',
  kind: 'confirm',
  prompt: 'Delete the event?',
  threadId: '42:7',
  agentId: 'calendar',
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
};

const context = (fromId: string, chatId: string, messageId: number, data: string): Context =>
  ({
    from: { id: Number(fromId) },
    chat: { id: Number(chatId) },
    callbackQuery: { data, message: { message_id: messageId } },
    answerCallbackQuery: vi.fn(async () => true),
    editMessageText: vi.fn(async () => ({})),
  }) as unknown as Context;

const logger = { warn: vi.fn(), error: vi.fn() };

afterEach(() => vi.unstubAllGlobals());

describe('HITL controller', () => {
  it('sends a keyboard prompt and resolves after the owner approves', async () => {
    const api = { sendMessage: vi.fn(async () => ({ message_id: 42 })) };
    const store = new MemoryStore();
    const fetchMock = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const controller = createHitlController({
      api: api as never,
      store,
      baseUrl: 'http://agent',
      ttlSeconds: 60,
      signForUser: async () => 'user-token',
      logger,
    });

    const pending = controller.present('42', '42:7', '7', event);
    await Promise.resolve();
    expect(api.sendMessage).toHaveBeenCalledWith(
      '42',
      expect.stringContaining('Delete the event?'),
      expect.objectContaining({ reply_markup: expect.anything() }),
    );
    expect(store.records.get('hitl_1')).toMatchObject({ messageId: 42, userId: '7' });

    const ctx = context('7', '42', 42, 'hitl_1:approve');
    await expect(controller.handleCallback(ctx)).resolves.toBe(true);
    await expect(pending).resolves.toMatchObject({ decision: 'approve', userId: '7' });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://agent/hitl',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer user-token' }),
      }),
    );
    expect(store.records.has('hitl_1')).toBe(false);
  });

  it('refuses a decision from another user without calling the server', async () => {
    const api = { sendMessage: vi.fn(async () => ({ message_id: 42 })) };
    const store = new MemoryStore();
    const fetchMock = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const controller = createHitlController({
      api: api as never,
      store,
      baseUrl: 'http://agent',
      ttlSeconds: 60,
      signForUser: async () => 'token',
      logger,
    });

    const pending = controller.present('42', '42:7', '7', event);
    await Promise.resolve();

    const intruder = context('8', '42', 42, 'hitl_1:approve');
    await controller.handleCallback(intruder);
    expect(intruder.answerCallbackQuery).toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringMatching(/not authorised/i) }),
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store.records.has('hitl_1')).toBe(true);

    // The owner can still decide.
    const owner = context('7', '42', 42, 'hitl_1:deny');
    await controller.handleCallback(owner);
    await expect(pending).resolves.toMatchObject({ decision: 'deny' });
  });

  it('reports an expired request', async () => {
    const api = { sendMessage: vi.fn(async () => ({ message_id: 1 })) };
    const controller = createHitlController({
      api: api as never,
      store: new MemoryStore(),
      baseUrl: 'http://agent',
      ttlSeconds: 60,
      signForUser: async () => undefined,
      logger,
    });
    const ctx = context('7', '42', 42, 'hitl_missing:approve');
    await controller.handleCallback(ctx);
    expect(ctx.answerCallbackQuery).toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringMatching(/expired/i) }),
    );
  });
});
