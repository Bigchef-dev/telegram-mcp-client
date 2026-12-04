import { InlineKeyboard, type Api, type Context } from 'grammy';
import type { HitlDecision, HitlSuspensionEvent } from '@shared/hitl/protocol';
import type { HitlRecord, HitlStore } from './store';

export interface HitlOutcome {
  decision: HitlDecision['decision'];
  value?: string;
  userId: string;
  decidedAt: string;
}

export interface HitlControllerDeps {
  api: Api;
  store: HitlStore;
  /** Base URL of the agent server (AG-UI endpoint without its path). */
  baseUrl: string;
  ttlSeconds: number;
  signForUser(userId: string, chatId: string): Promise<string | undefined>;
  logger: { warn: (obj: unknown, msg?: string) => void; error: (obj: unknown, msg?: string) => void };
}

export interface HitlController {
  /** Sends the prompt; resolves when the initiating user decides (or on expiry). */
  present(
    chatId: string,
    threadId: string,
    userId: string,
    event: HitlSuspensionEvent,
  ): Promise<HitlOutcome | null>;
  handleCallback(ctx: Context): Promise<boolean>;
}

const keyboardFor = (event: HitlSuspensionEvent): InlineKeyboard => {
  const keyboard = new InlineKeyboard();
  if (event.kind === 'select' && event.options) {
    event.options.forEach((option, index) => {
      keyboard.text(option, `${event.suspensionId}:select:${index}`).row();
    });
  } else {
    keyboard.text('✅ Approve', `${event.suspensionId}:approve`).text('❌ Reject', `${event.suspensionId}:deny`);
  }
  return keyboard;
};

const decisionText = (outcome: HitlOutcome): string => {
  if (outcome.decision === 'approve') return '✅ Approved';
  if (outcome.decision === 'deny') return '❌ Declined';
  return `✅ ${outcome.value ?? 'Selected'}`;
};

export function createHitlController(deps: HitlControllerDeps): HitlController {
  const waiting = new Map<string, (outcome: HitlOutcome | null) => void>();

  const present = async (
    chatId: string,
    threadId: string,
    userId: string,
    event: HitlSuspensionEvent,
  ): Promise<HitlOutcome | null> => {
    let messageId = 0;
    try {
      const sent = await deps.api.sendMessage(chatId, `❓ ${event.prompt}`, {
        reply_markup: keyboardFor(event),
      });
      messageId = sent.message_id;
    } catch (error) {
      deps.logger.error({ error }, 'failed to send human validation prompt');
      return null;
    }

    const record: HitlRecord = {
      suspensionId: event.suspensionId,
      kind: event.kind,
      threadId,
      chatId,
      userId,
      agentId: event.agentId,
      messageId,
      prompt: event.prompt,
      ...(event.options ? { options: event.options } : {}),
      createdAt: new Date().toISOString(),
      expiresAt: event.expiresAt,
    };
    await deps.store.save(record, deps.ttlSeconds).catch((error: unknown) => {
      deps.logger.warn({ error }, 'failed to persist human validation correlation');
    });

    return new Promise<HitlOutcome | null>((resolve) => {
      const timer = setTimeout(() => {
        waiting.delete(event.suspensionId);
        resolve(null);
      }, deps.ttlSeconds * 1000);
      timer.unref?.();
      waiting.set(event.suspensionId, (outcome) => {
        clearTimeout(timer);
        waiting.delete(event.suspensionId);
        resolve(outcome);
      });
    });
  };

  const handleCallback = async (ctx: Context): Promise<boolean> => {
    const data = ctx.callbackQuery?.data;
    if (!data) return false;
    const [suspensionId, action, extra] = data.split(':');
    if (!suspensionId || !action) return false;

    const record = await deps.store.get(suspensionId);
    if (!record) {
      await ctx.answerCallbackQuery({ text: '⏱️ This request expired.' }).catch(() => undefined);
      return true;
    }

    const fromId = String(ctx.from?.id ?? '');
    const chatId = String(ctx.chat?.id ?? '');
    const messageId = ctx.callbackQuery?.message?.message_id;
    if (fromId !== record.userId || chatId !== record.chatId || messageId !== record.messageId) {
      await ctx.answerCallbackQuery({ text: 'Not authorised for this request.' }).catch(() => undefined);
      return true;
    }

    const decision: HitlDecision =
      action === 'deny'
        ? { suspensionId, decision: 'deny' }
        : action === 'select'
          ? {
              suspensionId,
              decision: 'select',
              value: record.options?.[Number(extra)] ?? record.options?.[0] ?? '',
            }
          : { suspensionId, decision: 'approve' };

    const outcome: HitlOutcome = {
      decision: decision.decision,
      ...(decision.value ? { value: decision.value } : {}),
      userId: fromId,
      decidedAt: new Date().toISOString(),
    };

    const token = await deps.signForUser(fromId, chatId).catch(() => undefined);
    try {
      const response = await fetch(`${deps.baseUrl}/hitl`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(decision),
      });
      if (!response.ok) {
        await ctx
          .editMessageText(
            response.status === 409 || response.status === 404
              ? '⏱️ This request expired.'
              : '⚠️ The decision could not be applied.',
            { reply_markup: undefined },
          )
          .catch(() => undefined);
        await deps.store.delete(suspensionId);
        await ctx.answerCallbackQuery({ text: 'Request no longer valid.' }).catch(() => undefined);
        return true;
      }
    } catch (error) {
      deps.logger.error({ error }, 'failed to post human validation decision');
      await ctx.answerCallbackQuery({ text: '⚠️ Network error, try again.' }).catch(() => undefined);
      return true;
    }

    await ctx
      .editMessageText(decisionText(outcome), { reply_markup: undefined })
      .catch(() => undefined);
    await deps.store.delete(suspensionId);
    waiting.get(suspensionId)?.(outcome);
    await ctx.answerCallbackQuery({ text: decisionText(outcome) }).catch(() => undefined);
    return true;
  };

  return { present, handleCallback };
}
