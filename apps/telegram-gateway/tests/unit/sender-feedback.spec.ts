import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatActionRecord, ReactionRecord } from '@shared/contracts/run-trace';
import { MessageFeedback } from '../../src/ingress/feedback';
import { FakeSender } from '../helpers';

afterEach(() => {
  vi.useRealTimers();
});

const setup = (overrides: { chatType?: 'private' | 'channel'; messageId?: number } = {}) => {
  const sender = new FakeSender();
  const reactions: ReactionRecord[] = [];
  const chatActions: ChatActionRecord[] = [];
  const feedback = new MessageFeedback({
    sender,
    chatId: '1',
    chatType: overrides.chatType ?? 'private',
    ...(overrides.messageId !== undefined ? { messageId: overrides.messageId } : {}),
    reactions,
    chatActions,
  });
  return { sender, feedback, reactions, chatActions };
};

describe('MessageFeedback', () => {
  it('reacts on receipt and refreshes the chat action', async () => {
    vi.useFakeTimers();
    const { sender, feedback, reactions, chatActions } = setup({ messageId: 9 });
    await feedback.received();
    expect(sender.reactions[0]).toMatchObject({ messageId: 9, reactions: ['👀'] });
    expect(sender.chatActions).toEqual([{ chatId: '1', action: 'typing' }]);
    await vi.advanceTimersByTimeAsync(4_500);
    expect(sender.chatActions).toHaveLength(2);
    expect(reactions).toEqual([{ stage: 'received', applied: true }]);
    expect(chatActions).toHaveLength(2);
    await feedback.terminal('success');
  });

  it.each([
    ['success', '✅', 'success'],
    ['error', '❌', 'error'],
  ] as const)('marks %s', async (status, emoji, stage) => {
    const { sender, feedback, reactions } = setup({ messageId: 9 });
    await feedback.received();
    await feedback.terminal(status);
    expect(sender.reactions.at(-1)).toMatchObject({ reactions: [emoji] });
    expect(reactions.at(-1)).toEqual({ stage, applied: true });
  });

  it('removes the reaction on cancellation', async () => {
    const { sender, feedback } = setup({ messageId: 9 });
    await feedback.received();
    await feedback.terminal('interrupted');
    expect(sender.reactions.at(-1)).toMatchObject({ reactions: null });
  });

  it('skips channels and swallows Telegram failures', async () => {
    const channel = setup({ chatType: 'channel', messageId: 9 });
    await channel.feedback.received();
    await channel.feedback.terminal('success');
    expect(channel.sender.reactions).toHaveLength(0);
    expect(channel.sender.chatActions).toHaveLength(0);

    const sender = new FakeSender();
    sender.setMessageReaction = async () => {
      throw new Error('no reaction');
    };
    sender.sendChatAction = async () => {
      throw new Error('no action');
    };
    const reactions: ReactionRecord[] = [];
    const feedback = new MessageFeedback({ sender, chatId: '1', chatType: 'private', messageId: 9, reactions });
    await feedback.received();
    await feedback.terminal('success');
    expect(reactions).toEqual([
      { stage: 'received', applied: false },
      { stage: 'success', applied: false },
    ]);
  });
});
