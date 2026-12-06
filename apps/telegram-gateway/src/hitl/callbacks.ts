import { randomBytes } from 'node:crypto';
import { InlineKeyboard, type Api, type Context } from 'grammy';
import type { HitlDecision, HitlSuspensionEvent } from '@shared/hitl/protocol';
import type { HitlRecord, HitlStore } from './store';
import { getDefaultTranslator, type TranslateFn, type TranslationVars } from '../i18n';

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
  /** Translate a key for a given locale (falls back to English when omitted). */
  t?(locale: string, key: string, vars?: TranslationVars): string;
  /** Resolve the locale for the initiating user when not supplied by the caller. */
  resolveLocale?(userId: string): Promise<string>;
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
    locale?: string,
  ): Promise<HitlOutcome | null>;
  handleCallback(ctx: Context, t?: TranslateFn): Promise<boolean>;
}

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const newCallbackId = (): string => randomBytes(8).toString('hex');

const keyboardFor = (
  event: HitlSuspensionEvent,
  callbackId: string,
  t: TranslateFn,
): InlineKeyboard => {
  const keyboard = new InlineKeyboard();
  if (event.kind === 'select' && event.options) {
    event.options.forEach((option, index) => {
      keyboard.text(option.slice(0, 64), `${callbackId}:select:${index}`).row();
    });
  } else {
    keyboard
      .text(t('hitl-approve'), `${callbackId}:approve`)
      .text(t('hitl-reject'), `${callbackId}:deny`);
  }
  return keyboard;
};

/** Structured card: summary + ordered context entries + prompt, safely escaped. */
export const renderHitlCard = (event: HitlSuspensionEvent, t: TranslateFn = getDefaultTranslator()): string => {
  const lines = [`⚠️ <b>${escapeHtml(event.summary ?? t('hitl-summary-fallback'))}</b>`];
  for (const entry of event.context ?? []) {
    lines.push(`${escapeHtml(entry.label)} : <b>${escapeHtml(entry.value)}</b>`);
  }
  lines.push(escapeHtml(event.prompt));
  return `<blockquote>${lines.join('\n')}</blockquote>`;
};

const decisionText = (outcome: HitlOutcome, t: TranslateFn): string => {
  if (outcome.decision === 'approve') return t('hitl-approved');
  if (outcome.decision === 'deny') return t('hitl-declined');
  return t('hitl-selected', { value: outcome.value ?? '' });
};

export function createHitlController(deps: HitlControllerDeps): HitlController {
  const waiting = new Map<string, (outcome: HitlOutcome | null) => void>();

  const present = async (
    chatId: string,
    threadId: string,
    userId: string,
    event: HitlSuspensionEvent,
    locale?: string,
  ): Promise<HitlOutcome | null> => {
    const eventLocale = locale ?? (deps.resolveLocale ? await deps.resolveLocale(userId) : 'en');
    const tr: TranslateFn = deps.t
      ? (key, vars) => deps.t!(eventLocale, key, vars)
      : getDefaultTranslator();
    const callbackId = newCallbackId();
    let messageId = 0;
    try {
      const sent = await deps.api.sendMessage(chatId, renderHitlCard(event, tr), {
        parse_mode: 'HTML',
        reply_markup: keyboardFor(event, callbackId, tr),
      });
      messageId = sent.message_id;
    } catch (error) {
      deps.logger.error({ error }, 'failed to send human validation prompt');
      return null;
    }

    const record: HitlRecord = {
      callbackId,
      suspensionId: event.suspensionId,
      kind: event.kind,
      threadId,
      chatId,
      userId,
      agentId: event.agentId,
      messageId,
      locale: eventLocale,
      prompt: event.prompt,
      ...(event.summary ? { summary: event.summary } : {}),
      ...(event.context ? { context: event.context } : {}),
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

  const handleCallback = async (ctx: Context, callerT?: TranslateFn): Promise<boolean> => {
    const tt = callerT ?? getDefaultTranslator();
    const data = ctx.callbackQuery?.data;
    if (!data) return false;
    const [callbackId, action, extra] = data.split(':');
    if (!callbackId || !action) return false;

    const record = await deps.store.get(callbackId);
    if (!record) {
      await ctx.answerCallbackQuery({ text: tt('hitl-expired') }).catch(() => undefined);
      return true;
    }
    const tr: TranslateFn = deps.t
      ? (key, vars) => deps.t!(record.locale, key, vars)
      : tt;
    if (Date.parse(record.expiresAt) <= Date.now()) {
      await deps.store.delete(callbackId);
      await ctx.answerCallbackQuery({ text: tt('hitl-expired') }).catch(() => undefined);
      return true;
    }

    const fromId = String(ctx.from?.id ?? '');
    const chatId = String(ctx.chat?.id ?? '');
    const messageId = ctx.callbackQuery?.message?.message_id;
    if (fromId !== record.userId || chatId !== record.chatId || messageId !== record.messageId) {
      await ctx.answerCallbackQuery({ text: tt('hitl-not-authorised') }).catch(() => undefined);
      return true;
    }

    const decision: HitlDecision =
      action === 'deny'
        ? { suspensionId: record.suspensionId, decision: 'deny' }
        : action === 'select'
          ? {
              suspensionId: record.suspensionId,
              decision: 'select',
              value: record.options?.[Number(extra)] ?? record.options?.[0] ?? '',
            }
          : { suspensionId: record.suspensionId, decision: 'approve' };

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
              ? tr('hitl-expired')
              : tr('hitl-apply-failed'),
            { reply_markup: undefined },
          )
          .catch(() => undefined);
        await deps.store.delete(callbackId);
        await ctx.answerCallbackQuery({ text: tr('hitl-no-longer-valid') }).catch(() => undefined);
        return true;
      }
    } catch (error) {
      deps.logger.error({ error }, 'failed to post human validation decision');
      await ctx.answerCallbackQuery({ text: tr('hitl-network-error') }).catch(() => undefined);
      return true;
    }

    await ctx
      .editMessageText(decisionText(outcome, tr), { reply_markup: undefined })
      .catch(() => undefined);
    await deps.store.delete(callbackId);
    waiting.get(record.suspensionId)?.(outcome);
    await ctx.answerCallbackQuery({ text: decisionText(outcome, tr) }).catch(() => undefined);
    return true;
  };

  return { present, handleCallback };
}
