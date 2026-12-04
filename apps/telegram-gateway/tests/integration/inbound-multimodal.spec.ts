import { describe, expect, it } from 'vitest';
import { AbortRegistry } from '../../src/agui/abort-registry';
import type { AgUiClient } from '../../src/agui/client';
import { StaticAgentTargetResolver } from '../../src/agui/static-agent-resolver';
import { handleInboundMessage, type HandlerDeps } from '../../src/ingress/message.handler';
import type { TranscriptionPort } from '@shared/ports/transcription';
import type { OcrPort } from '@shared/ports/ocr';
import { NOTICES } from '../../src/ingress/media-router';
import { FakeSender, MemSessionStore, MemTraceStore, testAgentTarget, testConfig } from '../helpers';

const countingAgui = (): { agui: AgUiClient; calls: () => number } => {
  let calls = 0;
  return {
    agui: {
      async *stream() {
        calls += 1;
        yield { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: 'ok' } as never;
      },
    },
    calls: () => calls,
  };
};

const depsFor = (
  agui: AgUiClient,
  overrides: { ocr?: OcrPort; transcription?: TranscriptionPort } = {},
): HandlerDeps => {
  const sender = new FakeSender();
  const config = testConfig('http://127.0.0.1:1/run');
  return {
    session: new MemSessionStore(),
    traces: new MemTraceStore(),
    resolver: new StaticAgentTargetResolver(testAgentTarget(config.AGUI_ENDPOINT)),
    agui,
    sender,
    aborts: new AbortRegistry(),
    config,
    media: {
      ocr: overrides.ocr ?? { recognize: async () => ({ text: '', confidence: 0 }) },
      transcription: overrides.transcription ?? { transcribe: async () => ({ text: '' }) },
      minConfidence: 0.4,
    },
  };
};

describe('inbound multimodal', () => {
  it('runs the agent after OCR reads an image', async () => {
    const { agui, calls } = countingAgui();
    const deps = depsFor(agui, { ocr: { recognize: async () => ({ text: 'invoice 42', confidence: 1 }) } });
    const replies: string[] = [];
    await handleInboundMessage(deps, {
      chatId: '1',
      userId: '2',
      input: { type: 'photo', file: { data: new Uint8Array([1]) } },
      reply: async (t) => {
        replies.push(t);
      },
    });
    expect(calls()).toBe(1);
    expect(replies).toHaveLength(0);
  });

  it('runs the agent after voice transcription', async () => {
    const { agui, calls } = countingAgui();
    const deps = depsFor(agui, { transcription: { transcribe: async () => ({ text: 'hello' }) } });
    await handleInboundMessage(deps, {
      chatId: '1',
      userId: '2',
      input: { type: 'voice', file: { data: new Uint8Array([1]) } },
      reply: async () => undefined,
    });
    expect(calls()).toBe(1);
  });

  it('does not call the agent for an unsupported type', async () => {
    const { agui, calls } = countingAgui();
    const deps = depsFor(agui);
    const replies: string[] = [];
    await handleInboundMessage(deps, {
      chatId: '1',
      userId: '2',
      input: { type: 'sticker' },
      reply: async (t) => {
        replies.push(t);
      },
    });
    expect(calls()).toBe(0);
    expect(replies[0]).toBe(NOTICES.unsupported);
  });
});
