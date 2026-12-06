import { describe, expect, it, vi } from 'vitest';
import type { Context } from 'grammy';
import { createVerboseCommand, handleVerboseCallback } from '../../src/commands/verbose';
import { renderActivityBlock } from '../../src/egress/activity-block';
import { MemUserPreferenceStore } from '../helpers';
import type { CommandContext } from '../../src/commands/types';
import { enT } from '../helpers';

const commandContext = (
  overrides: Partial<CommandContext> & { userId?: string; chatType?: CommandContext['chatType'] } = {},
): { ctx: CommandContext; replies: string[]; markups: unknown[] } => {
  const replies: string[] = [];
  const markups: unknown[] = [];
  const ctx: CommandContext = {
    chatId: '1',
    userId: overrides.userId ?? '7',
    args: overrides.args ?? [],
    locale: 'en',
    t: enT,
    ...(overrides.chatType ? { chatType: overrides.chatType } : {}),
    reply: async (text) => {
      replies.push(text);
    },
    replyWithMarkup: async (text, markup) => {
      replies.push(text);
      markups.push(markup);
    },
    sendJsonFile: async () => undefined,
  };
  return { ctx, replies, markups };
};

const callbackContext = (fromId: string, data: string) =>
  ({
    from: { id: Number(fromId) },
    callbackQuery: { data },
    answerCallbackQuery: vi.fn(async () => true),
    editMessageText: vi.fn(async () => ({})),
  }) as unknown as Context;

describe('/verbose', () => {
  it('defaults off and applies immediately in private chats', async () => {
    const preferences = new MemUserPreferenceStore();
    const command = createVerboseCommand({ preferences });
    const first = commandContext({ chatType: 'private' });
    await command(first.ctx);
    expect(first.replies[0]).toContain('off');

    const second = commandContext({ chatType: 'private', args: ['on'] });
    await command(second.ctx);
    expect(second.replies[0]).toContain('on');
    expect(await preferences.getVerbose('7')).toBe(true);
  });

  it('rejects invalid arguments', async () => {
    const store = new MemUserPreferenceStore();
    const command = createVerboseCommand({ preferences: store });
    const { ctx, replies } = commandContext({ chatType: 'private', args: ['maybe'] });
    await command(ctx);
    expect(replies[0]).toContain('Usage');
  });

  it('warns and confirms in group chats with short callback data', async () => {
    const store = new MemUserPreferenceStore();
    const command = createVerboseCommand({ preferences: store });
    const { ctx, replies, markups } = commandContext({ chatType: 'group', args: ['on'] });
    await command(ctx);
    expect(replies[0]).toContain('visible to every participant');
    const keyboard = markups[0] as { inline_keyboard: Array<Array<{ callback_data: string }>> };
    const data = keyboard.inline_keyboard.flat().map((button) => button.callback_data);
    expect(data.every((value) => Buffer.byteLength(value, 'utf8') <= 64)).toBe(true);
    expect(await store.getVerbose('7')).toBe(false);
  });

  it('only lets the initiator confirm the group toggle', async () => {
    const store = new MemUserPreferenceStore();
    const intruder = callbackContext('8', 'verbose:7:confirm:on');
    await handleVerboseCallback(intruder, { preferences: store }, enT);
    expect(intruder.answerCallbackQuery).toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringMatching(/requester/i) }),
    );
    expect(await store.getVerbose('7')).toBe(false);

    const owner = callbackContext('7', 'verbose:7:confirm:on');
    await handleVerboseCallback(owner, { preferences: store }, enT);
    expect(await store.getVerbose('7')).toBe(true);

    const cancel = callbackContext('7', 'verbose:7:cancel:off');
    await handleVerboseCallback(cancel, { preferences: store }, enT);
    expect(await store.getVerbose('7')).toBe(true);
  });

  it('shows truncated, masked details only when verbose', () => {
    const steps = [
      {
        stepId: 's1',
        label: 'caldav_create_event',
        status: 'done' as const,
        argumentsSummary: JSON.stringify({ token: 'sk-secret-value-1234567890', summary: 'x'.repeat(300) }),
        durationMs: 320,
      },
    ];
    const compact = renderActivityBlock(steps, false);
    expect(compact).not.toContain('sk-secret-value');
    expect(compact).not.toContain('320 ms');
    const verbose = renderActivityBlock(steps, true);
    expect(verbose).not.toContain('sk-secret-value');
    expect(verbose).toContain('[REDACTED]');
    expect(verbose).toContain('320 ms');
    expect(verbose).toContain('…');
  });
});
