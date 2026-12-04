import { Bot, InputFile, type Context } from 'grammy';
import { apiThrottler } from '@grammyjs/transformer-throttler';
import type { AppConfig } from '../config/env';
import type { AgentTargetResolver } from '@shared/ports/agent-target-resolver';
import type { CoreSessionStore } from '@shared/ports/core-session-store';
import type { TraceStore } from '@shared/ports/trace-store';
import type { AbortRegistry } from '../agui/abort-registry';
import type { AgUiClient } from '../agui/client';
import type { Sender } from '../egress/sender';
import type { MediaRouterDeps } from '../ingress/media-router';
import { handleInboundMessage, type HandlerDeps } from '../ingress/message.handler';
import { LocalOcrAdapter } from '../ingress/media/ocr.adapter';
import { HttpOcrAdapter } from '../ingress/media/http-ocr.adapter';
import { MistralTranscriptionAdapter } from '../ingress/media/transcription.adapter';
import { createGrammyOutboundSenders } from '../outbound/grammy-senders';
import { DefaultOutboundDispatcher } from '../outbound/outbound.dispatcher';
import { createStartCommand } from '../commands/start';
import { createHelpCommand } from '../commands/help';
import { createPingCommand } from '../commands/ping';
import { createMemoryCommand } from '../commands/memory';
import { createMemoryStatsCommand } from '../commands/memory-stats';
import { createClearCommand } from '../commands/clear';
import { createStopCommand } from '../commands/stop';
import { createInspectCommand } from '../commands/inspect';
import { createWhoamiCommand } from '../commands/whoami';
import type { CommandContext } from '../commands/types';
import { createAgentsCommand, handleAgentCallback } from '../commands/agents';
import { createHitlController } from '../hitl/callbacks';
import type { HitlStore } from '../hitl/store';
import type { AgentSelectionStore } from '../session/agent-selection-store';
import { createLogger } from '@shared/logging/logger';

const logger = createLogger('telegram-bot');

export interface BotDeps {
  session: CoreSessionStore;
  traces: TraceStore;
  resolver: AgentTargetResolver;
  agui: AgUiClient;
  aborts: AbortRegistry;
  config: AppConfig;
  media?: MediaRouterDeps;
  hitlStore: HitlStore;
  selection: AgentSelectionStore;
  signForUser(userId: string, chatId: string): Promise<string | undefined>;
}

const toBuffer = (data: unknown): Buffer => Buffer.from(JSON.stringify(data, null, 2), 'utf8');

export const createGrammySender = (bot: Bot): Sender => ({
  async sendMessage(chatId, text, extra) {
    const message = await bot.api.sendMessage(chatId, text, extra);
    return { messageId: message.message_id };
  },
  async editMessageText(chatId, messageId, text, extra) {
    await bot.api.editMessageText(chatId, messageId, text, extra);
  },
  async sendJsonFile(chatId, filename, data) {
    await bot.api.sendDocument(chatId, new InputFile(toBuffer(data), filename));
  },
});

const buildCommandContext = (
  bot: Bot,
  chatId: string,
  userId: string,
  args: string[],
  reply: (text: string) => Promise<unknown>,
): CommandContext => ({
  chatId,
  userId,
  args,
  reply: async (text) => {
    await reply(text);
  },
  sendJsonFile: async (filename, data) => {
    await bot.api.sendDocument(chatId, new InputFile(toBuffer(data), filename));
  },
});

const downloadFile = async (
  ctx: Context,
  fileId: string,
  fallbackMime: string,
): Promise<{ data: Uint8Array; mimeType: string }> => {
  const file = await ctx.api.getFile(fileId);
  if (!file.file_path) throw new Error('Telegram file has no path');
  const url = `https://api.telegram.org/file/bot${ctx.api.token}/${file.file_path}`;
  const response = await fetch(url);
  const buffer = new Uint8Array(await response.arrayBuffer());
  return { data: buffer, mimeType: response.headers.get('content-type') ?? fallbackMime };
};

const detectUnsupportedType = (message: Record<string, unknown>): string => {
  const candidates = [
    'animation',
    'video',
    'video_note',
    'sticker',
    'document',
    'contact',
    'location',
    'venue',
    'dice',
    'story',
  ];
  return candidates.find((key) => key in message) ?? 'unknown';
};

const pollSummaryOf = (message: Record<string, unknown>): {
  question: string;
  options: string[];
  isAnonymous: boolean;
  allowsMultipleAnswers: boolean;
  type: 'regular' | 'quiz';
  correctOptionId?: number;
  explanation?: string;
  totalVoterCount?: number;
} | undefined => {
  const poll = message.poll as
    | {
        question?: string;
        options?: Array<{ text?: string }>;
        is_anonymous?: boolean;
        allows_multiple_answers?: boolean;
        type?: string;
        correct_option_id?: number;
        explanation?: string;
        total_voter_count?: number;
      }
    | undefined;
  if (!poll?.question) return undefined;
  return {
    question: poll.question,
    options: (poll.options ?? []).map((o) => o.text ?? ''),
    isAnonymous: poll.is_anonymous ?? true,
    allowsMultipleAnswers: poll.allows_multiple_answers ?? false,
    type: poll.type === 'quiz' ? 'quiz' : 'regular',
    ...(poll.correct_option_id !== undefined ? { correctOptionId: poll.correct_option_id } : {}),
    ...(poll.explanation ? { explanation: poll.explanation } : {}),
    ...(poll.total_voter_count !== undefined ? { totalVoterCount: poll.total_voter_count } : {}),
  };
};

export function createBot(token: string, deps: BotDeps): Bot {
  const bot = new Bot(token);
  bot.api.config.use(apiThrottler());

  const start = createStartCommand();
  const help = createHelpCommand();
  const ping = createPingCommand();
  const memory = createMemoryCommand({ session: deps.session, historyDepth: deps.config.HISTORY_DEPTH });
  const memoryStats = createMemoryStatsCommand({
    session: deps.session,
    historyDepth: deps.config.HISTORY_DEPTH,
  });
  const clearRemoteMemory = async (threadId: string): Promise<void> => {
    const url = new URL(deps.config.AGUI_ENDPOINT);
    url.pathname = '/clear';
    url.search = '';
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ threadId }),
    });
    if (!response.ok) throw new Error(`clear failed with status ${response.status}`);
  };
  const clear = createClearCommand({
    session: deps.session,
    selection: deps.selection,
    clearRemoteMemory,
  });
  const stop = createStopCommand({ aborts: deps.aborts, session: deps.session });
  const inspect = createInspectCommand({ traces: deps.traces });
  const whoami = createWhoamiCommand({ resolver: deps.resolver, traces: deps.traces, config: deps.config });
  const agents = createAgentsCommand({ config: deps.config, selection: deps.selection });

  const handlers: Array<[string, (ctx: CommandContext) => Promise<void>]> = [
    ['start', start],
    ['help', help],
    ['ping', ping],
    ['memory', memory],
    ['memory_stats', memoryStats],
    ['clear', clear],
    ['stop', stop],
    ['inspect', inspect],
    ['whoami', whoami],
    ['agents', agents],
  ];

  for (const [command, handler] of handlers) {
    bot.command(command, async (ctx) => {
      const chatId = String(ctx.chat?.id ?? ctx.from?.id ?? '0');
      const userId = String(ctx.from?.id ?? '0');
      const args = (ctx.match ?? '').trim().split(/\s+/).filter(Boolean);
      await handler(buildCommandContext(bot, chatId, userId, args, (t) => ctx.reply(t)));
    });
  }

  const sender = createGrammySender(bot);
  const outboundDeps = {
    dispatcher: new DefaultOutboundDispatcher(createGrammyOutboundSenders(bot.api)),
    maxPerTurn: deps.config.OUTBOUND_MAX_PER_TURN,
    paidMediaEnabled: deps.config.TELEGRAM_PAID_MEDIA_ENABLED,
  };
  const mediaDeps: MediaRouterDeps =
    deps.media ?? {
      ocr: !deps.config.OCR_ENABLED
        ? { recognize: async () => ({ text: '', confidence: 0 }) }
        : deps.config.OCR_ENDPOINT
          ? new HttpOcrAdapter(deps.config.OCR_ENDPOINT, deps.config.OCR_LANGUAGES)
          : new LocalOcrAdapter(),
      transcription: new MistralTranscriptionAdapter(
        deps.config.MISTRAL_API_KEY,
        deps.config.VOICE_GATEWAY_MODEL,
      ),
      minConfidence: deps.config.OCR_MIN_CONFIDENCE,
    };

  const hitl = createHitlController({
    api: bot.api,
    store: deps.hitlStore,
    baseUrl: new URL(deps.config.AGUI_ENDPOINT).origin,
    ttlSeconds: deps.config.HITL_TTL_SECONDS,
    signForUser: deps.signForUser,
    logger: {
      warn: (obj, msg) => logger.warn(obj as object, msg),
      error: (obj, msg) => logger.error(obj as object, msg),
    },
  });

  bot.on('callback_query:data', async (ctx) => {
    const data = ctx.callbackQuery.data;
    if (data.startsWith('agent:')) {
      await handleAgentCallback(ctx, { config: deps.config, selection: deps.selection });
      return;
    }
    await hitl.handleCallback(ctx);
  });

  const handlerDeps: HandlerDeps = {
    session: deps.session,
    traces: deps.traces,
    resolver: deps.resolver,
    agui: deps.agui,
    sender,
    aborts: deps.aborts,
    config: deps.config,
    outbound: outboundDeps,
    media: mediaDeps,
    hitl: {
      present: (chatId, threadId, userId, event) => hitl.present(chatId, threadId, userId, event),
    },
  };

  bot.on('message', async (ctx) => {
    const message = ctx.message as unknown as Record<string, unknown>;
    const chatId = String(ctx.chat.id);
    const userId = String(ctx.from?.id ?? '0');
    const reply = async (text: string): Promise<void> => {
      await ctx.reply(text);
    };

    if (typeof message.text === 'string' && message.text.startsWith('/')) return;

    if (typeof message.text === 'string') {
      await handleInboundMessage(handlerDeps, {
        chatId,
        userId,
        input: {
          type: 'text',
          text: message.text,
          forwarded: message.forward_origin !== undefined,
        },
        reply,
      });
      return;
    }

    if ('photo' in message && Array.isArray(message.photo) && message.photo.length > 0) {
      const sizes = message.photo as Array<{ file_id: string }>;
      const largest = sizes[sizes.length - 1];
      if (!largest) return;
      const file = await downloadFile(ctx, largest.file_id, 'image/jpeg');
      await handleInboundMessage(handlerDeps, {
        chatId,
        userId,
        input: {
          type: 'photo',
          file,
          ...(typeof message.caption === 'string' ? { caption: message.caption } : {}),
        },
        reply,
      });
      return;
    }

    if ('voice' in message) {
      const voice = message.voice as { file_id: string; mime_type?: string };
      const file = await downloadFile(ctx, voice.file_id, voice.mime_type ?? 'audio/ogg');
      await handleInboundMessage(handlerDeps, {
        chatId,
        userId,
        input: { type: 'voice', file },
        reply,
      });
      return;
    }

    if ('audio' in message) {
      const audio = message.audio as { file_id: string; mime_type?: string };
      const file = await downloadFile(ctx, audio.file_id, audio.mime_type ?? 'audio/mpeg');
      await handleInboundMessage(handlerDeps, {
        chatId,
        userId,
        input: { type: 'audio', file },
        reply,
      });
      return;
    }

    if ('poll' in message) {
      const poll = pollSummaryOf(message);
      await handleInboundMessage(handlerDeps, {
        chatId,
        userId,
        input: poll ? { type: 'poll', poll } : { type: 'poll' },
        reply,
      });
      return;
    }

    await handleInboundMessage(handlerDeps, {
      chatId,
      userId,
      input: { type: detectUnsupportedType(message) },
      reply,
    });
  });

  bot.catch(async (error) => {
    const reply = error.ctx?.reply?.bind(error.ctx);
    if (reply) {
      await reply('❌ An unexpected error occurred. Please try again.').catch(() => undefined);
    }
  });

  return bot;
}
