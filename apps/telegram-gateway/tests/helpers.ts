import { fileURLToPath } from 'node:url';
import jsonpatch, { type Operation } from 'fast-json-patch';
import type { CoreSessionStore, SessionMessage } from '@shared/ports/core-session-store';
import type { TraceStore } from '@shared/ports/trace-store';
import type { RunTrace } from '@shared/contracts/run-trace';
import type { Sender, SendExtra } from '../src/egress/sender';
import type { UserPreferenceStore } from '@shared/ports/user-preference-store';
import type { AppConfig } from '../src/config/env';
import { getDefaultTranslator } from '../src/i18n';

export class MemSessionStore implements CoreSessionStore {
  private history = new Map<string, SessionMessage[]>();
  private state = new Map<string, unknown>();
  private locks = new Set<string>();

  async acquireLock(threadId: string): Promise<boolean> {
    if (this.locks.has(threadId)) return false;
    this.locks.add(threadId);
    return true;
  }
  async releaseLock(threadId: string): Promise<void> {
    this.locks.delete(threadId);
  }
  async forceReleaseLock(threadId: string): Promise<void> {
    this.locks.delete(threadId);
  }
  async getHistory(threadId: string, limit: number): Promise<SessionMessage[]> {
    return (this.history.get(threadId) ?? []).slice(-limit);
  }
  async appendMessages(threadId: string, messages: SessionMessage[]): Promise<void> {
    const list = this.history.get(threadId) ?? [];
    this.history.set(threadId, [...list, ...messages]);
  }
  async getState(threadId: string): Promise<unknown | null> {
    return this.state.get(threadId) ?? null;
  }
  async clearThread(threadId: string): Promise<void> {
    this.history.delete(threadId);
    this.state.delete(threadId);
  }
  async applyStateDelta(threadId: string, delta: unknown): Promise<unknown> {
    const current = (this.state.get(threadId) as object | undefined) ?? {};
    const patch = Array.isArray(delta) ? (delta as Operation[]) : [];
    const next = jsonpatch.applyPatch(structuredClone(current), patch, true, false).newDocument;
    this.state.set(threadId, next);
    return next;
  }
}

export class MemTraceStore implements TraceStore {
  readonly traces = new Map<string, RunTrace>();
  private lastByThread = new Map<string, string>();

  async save(trace: RunTrace): Promise<void> {
    this.traces.set(trace.traceId, trace);
    this.lastByThread.set(trace.threadId, trace.traceId);
  }
  async get(traceId: string): Promise<RunTrace | null> {
    return this.traces.get(traceId) ?? null;
  }
  async getLast(threadId: string): Promise<RunTrace | null> {
    const id = this.lastByThread.get(threadId);
    return id ? this.traces.get(id) ?? null : null;
  }
}

export interface CapturedMessage {
  chatId: string;
  messageId?: number;
  text: string;
  extra?: SendExtra;
}

export class FakeSender implements Sender {
  readonly sent: CapturedMessage[] = [];
  readonly edits: CapturedMessage[] = [];
  readonly replyMarkups: Array<{ chatId: string; messageId: number; replyMarkup: unknown }> = [];
  readonly chatActions: Array<{ chatId: string; action: string }> = [];
  readonly reactions: Array<{ chatId: string; messageId: number; reactions: string[] | null }> = [];
  readonly documents: Array<{ chatId: string; filename: string; data: unknown }> = [];
  private nextId = 1;

  async sendMessage(chatId: string, text: string, extra?: SendExtra): Promise<{ messageId: number }> {
    const messageId = this.nextId++;
    this.sent.push({ chatId, messageId, text, extra });
    return { messageId };
  }
  async editMessageText(chatId: string, messageId: number, text: string, extra?: SendExtra): Promise<void> {
    this.edits.push({ chatId, messageId, text, extra });
  }
  async editMessageReplyMarkup(chatId: string, messageId: number, replyMarkup: unknown): Promise<void> {
    this.replyMarkups.push({ chatId, messageId, replyMarkup });
  }
  async sendChatAction(chatId: string, action: string): Promise<void> {
    this.chatActions.push({ chatId, action });
  }
  async setMessageReaction(chatId: string, messageId: number, reactions: string[] | null): Promise<void> {
    this.reactions.push({ chatId, messageId, reactions });
  }
  async sendJsonFile(chatId: string, filename: string, data: unknown): Promise<void> {
    this.documents.push({ chatId, filename, data });
  }
}

/** English translator backed by the shipped catalogue (for tests). */
export const enT = getDefaultTranslator();

export class MemUserPreferenceStore implements UserPreferenceStore {
  private readonly verbose = new Map<string, boolean>();
  private readonly language = new Map<string, string>();
  async getVerbose(userId: string): Promise<boolean> {
    return this.verbose.get(userId) ?? false;
  }
  async setVerbose(userId: string, enabled: boolean): Promise<void> {
    this.verbose.set(userId, enabled);
  }
  async getLanguage(userId: string): Promise<string | null> {
    return this.language.get(userId) ?? null;
  }
  async setLanguage(userId: string, locale: string): Promise<void> {
    this.language.set(userId, locale);
  }
}

/** Agent target bound to the single test bot. */
export const testAgentTarget = (endpoint: string) => ({
  agentId: 'agent-a',
  agentName: 'Agent A',
  endpoint,
});

export const testConfig = (endpoint: string): AppConfig => ({
  AGUI_ENDPOINT: endpoint,
  REDIS_URL: 'redis://localhost:6379',
  HISTORY_DEPTH: 20,
  RUN_MAX_DURATION_MS: 5000,
  LOCK_TTL_MS: 6000,
  DEBOUNCE_MS: 10,
  OUTBOUND_MAX_PER_TURN: 5,
  TELEGRAM_PAID_MEDIA_ENABLED: false,
  OCR_ENGINE: 'tesseract',
  OCR_MIN_CONFIDENCE: 0.4,
  VOICE_GATEWAY_MODEL: 'voxtral-mini-latest',
  OCR_ENABLED: false,
  OCR_LANGUAGES: ['eng', 'fra'],
  TIMEZONE: 'Europe/Paris',
  HITL_TTL_SECONDS: 3600,
  DEFAULT_LOCALE: 'en',
  LOCALES_DIR: fileURLToPath(new URL('../locales', import.meta.url)),
  AGENT_BOTS: [
    { agentId: 'agent-a', agentName: 'Agent A', botToken: '123456:test-token', dedicated: true },
  ],
  SYSTEM_CONFIG: {
    version: 1,
    gateway: {
      debounceMs: 10,
      maxHistoryMessages: 20,
      timezone: 'Europe/Paris',
      hitlTtlSeconds: 3600,
      ocr: { enabled: false, languages: ['eng', 'fra'] },
      language: { defaultLocale: 'en' },
    },
    mastra: {
      defaultAgent: 'agent-a',
      mcpServers: [],
      agents: [
        {
          id: 'agent-a',
          type: 'mastra-local',
          name: 'Agent A',
          model: 'mistral/mistral-small-latest',
          allowedRoles: [],
          mcpServers: [],
          a2aPeers: [],
          subAgents: [],
          hitlTools: [],
        },
      ],
    },
  },
});
