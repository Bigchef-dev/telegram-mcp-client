import { describe, expect, it } from 'vitest';
import type { OutboundDispatcher } from '@shared/ports/outbound-dispatcher';
import { createVerboseCommand } from '../../src/commands/verbose';
import { MessageRenderer } from '../../src/egress/renderer';
import { renderActivityBlock } from '../../src/egress/activity-block';
import { renderHitlCard } from '../../src/hitl/callbacks';
import { MessageFeedback } from '../../src/ingress/feedback';
import { ClientToolRegistry } from '../../src/tools/tools-registry';
import { FakeSender, MemUserPreferenceStore } from '../helpers';
import { enT } from '../helpers';

const sender = () => new FakeSender();

describe('rendering quickstart scenarios', () => {
  it('scenario 1: streams escaped text then finalizes Telegram HTML', async () => {
    const s = sender();
    const renderer = new MessageRenderer({ chatId: '1', agentName: 'Agent', sender: s, debounceMs: 5 });
    renderer.addActivity({ stepId: 'c1', label: 'search', status: 'running' });
    renderer.appendText('**bold**');
    await renderer.stop();
    expect(s.sent[0]?.text).toContain('<blockquote expandable>');
    expect(s.sent[0]?.text).toContain('▍');
    renderer.appendText(' and [x](https://e.com)');
    await renderer.finalize();
    const last = s.edits.at(-1)?.text ?? '';
    expect(last).toContain('<b>bold</b>');
    expect(last).toContain('<a href="https://e.com">x</a>');
    expect(last).not.toContain('▍');
    expect(s.edits.at(-1)?.extra?.link_preview_options).toEqual({ is_disabled: true });
  });

  it('scenario 2: sends a full poll through the native registry', async () => {
    const s = sender();
    const dispatched: unknown[] = [];
    const dispatcher: OutboundDispatcher = {
      async dispatch(instruction) {
        dispatched.push(instruction);
        return { status: 'sent', telegramMessageId: 10, pollId: 'poll-10' };
      },
    };
    const registry = new ClientToolRegistry({ dispatcher, sender: s, getMessageId: () => 1 });
    const result = await registry.execute(
      {
        toolCallId: 'p1',
        name: 'telegram_send_poll',
        arguments: {
          question: 'Q?',
          options: [{ text: 'Oui', media: { type: 'link', url: 'https://e.com' } }, { text: 'Non' }],
          description: 'Context',
          descriptionMedia: { type: 'photo', media: 'photo-id' },
          type: 'quiz',
          correctOptionIds: [0],
          explanation: 'Because',
        },
        threadId: '1:2',
        agentId: 'agent-a',
        runId: 'r1',
        sequence: 0,
      },
      { traceId: 't1', threadId: '1:2', chatId: '1', agentId: 'agent-a' },
    );
    expect(result).toMatchObject({ status: 'sent', pollId: 'poll-10' });
    expect(dispatched).toHaveLength(1);
  });

  it('scenario 3: dedupes a replayed client tool', async () => {
    const s = sender();
    let calls = 0;
    const registry = new ClientToolRegistry({
      dispatcher: { async dispatch() { calls += 1; return { status: 'sent', telegramMessageId: 1 }; } },
      sender: s,
      getMessageId: () => 1,
    });
    const call = {
      toolCallId: 'p1',
      name: 'telegram_send' as const,
      arguments: { kind: 'text', payload: { text: 'hi' } },
      threadId: '1:2',
      agentId: 'agent-a',
      runId: 'r1',
      sequence: 0,
    };
    await registry.execute(call, { traceId: 't1', threadId: '1:2', chatId: '1', agentId: 'agent-a' });
    await registry.execute(call, { traceId: 't1', threadId: '1:2', chatId: '1', agentId: 'agent-a' });
    expect(calls).toBe(1);
  });

  it('scenario 4: attaches a URL button', async () => {
    const s = sender();
    const registry = new ClientToolRegistry({
      dispatcher: { async dispatch() { return { status: 'sent', telegramMessageId: 1 }; } },
      sender: s,
      getMessageId: () => 5,
    });
    await registry.execute(
      {
        toolCallId: 'u1',
        name: 'telegram_attach_url_button',
        arguments: { label: 'Voir', url: 'https://example.com' },
        threadId: '1:2',
        agentId: 'agent-a',
        runId: 'r1',
        sequence: 0,
      },
      { traceId: 't1', threadId: '1:2', chatId: '1', agentId: 'agent-a' },
    );
    expect(s.replyMarkups[0]?.replyMarkup).toEqual({
      inline_keyboard: [[{ text: 'Voir', url: 'https://example.com' }]],
    });
  });

  it('scenario 4b: keeps the URL button when the answer message is edited', async () => {
    const s = sender();
    const renderer = new MessageRenderer({ chatId: '1', agentName: 'Agent', sender: s, debounceMs: 5 });
    const registry = new ClientToolRegistry({
      dispatcher: { async dispatch() { return { status: 'sent', telegramMessageId: 1 }; } },
      sender: s,
      getMessageId: () => renderer.getMessageId(),
      onReplyMarkup: (markup) => renderer.setReplyMarkup(markup),
    });
    renderer.appendText('Réponse');
    await renderer.start();
    await registry.execute(
      {
        toolCallId: 'u2',
        name: 'telegram_attach_url_button',
        arguments: { label: '📅 Voir dans l’agenda', url: 'https://example.com/event' },
        threadId: '1:2',
        agentId: 'agent-a',
        runId: 'r1',
        sequence: 0,
      },
      { traceId: 't1', threadId: '1:2', chatId: '1', agentId: 'agent-a' },
    );
    renderer.appendText(' suite du texte');
    await renderer.finalize();
    const keyboard = { inline_keyboard: [[{ text: '📅 Voir dans l’agenda', url: 'https://example.com/event' }]] };
    expect(s.edits.at(-1)?.extra?.reply_markup).toEqual(keyboard);
  });

  it('scenario 5: renders an escaped HITL card', () => {
    const card = renderHitlCard({
      suspensionId: 'h1',
      kind: 'confirm',
      prompt: '<b>Delete?</b>',
      summary: 'Validation',
      context: [{ label: 'Action', value: 'Delete <x>' }],
      threadId: '1:2',
      agentId: 'agent-a',
      expiresAt: new Date().toISOString(),
    });
    expect(card).toContain('<blockquote>');
    expect(card).toContain('&lt;b&gt;Delete?&lt;/b&gt;');
    expect(card).toContain('Delete &lt;x&gt;');
  });

  it('scenario 6: reacts and refreshes chat actions', async () => {
    const s = sender();
    const feedback = new MessageFeedback({ sender: s, chatId: '1', chatType: 'private', messageId: 2 });
    await feedback.received();
    await feedback.terminal('success');
    expect(s.reactions.map((r) => r.reactions)).toEqual([['👀'], ['✅']]);
    expect(s.chatActions[0]?.action).toBe('typing');
  });

  it('scenario 7: toggles verbose per user', async () => {
    const preferences = new MemUserPreferenceStore();
    const command = createVerboseCommand({ preferences });
    await command({
      chatId: '1',
      userId: '7',
      chatType: 'private',
      args: ['on'],
      locale: 'en',
      t: enT,
      reply: async () => undefined,
      sendJsonFile: async () => undefined,
    });
    expect(await preferences.getVerbose('7')).toBe(true);
    const activity = renderActivityBlock(
      [{ stepId: 's', label: 'tool', status: 'done', argumentsSummary: '{"token":"sk-ABCDEFGHIJKLMNOP1234"}', durationMs: 10 }],
      true,
    );
    expect(activity).toContain('[REDACTED]');
    expect(activity).toContain('10 ms');
  });

  it('scenario 8: retries a 429 without losing buffered text', async () => {
    const s = sender();
    let attempts = 0;
    const original = s.editMessageText.bind(s);
    s.editMessageText = async (chatId, messageId, text, extra) => {
      attempts += 1;
      if (attempts === 1) throw Object.assign(new Error('Too Many Requests'), { parameters: { retry_after: 0 } });
      await original(chatId, messageId, text, extra);
    };
    const renderer = new MessageRenderer({ chatId: '1', agentName: 'Agent', sender: s, debounceMs: 1 });
    renderer.appendText('first');
    await renderer.stop();
    renderer.appendText(' second');
    await renderer.finalize();
    expect(renderer.getBody()).toContain('first second');
    expect(s.edits.at(-1)?.text).toContain('first second');
  });
});
