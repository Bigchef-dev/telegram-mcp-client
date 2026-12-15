import { describe, expect, it } from 'vitest';
import type { OcrPort } from '@shared/ports/ocr';
import type { TranscriptionPort } from '@shared/ports/transcription';
import { NOTICE_KEYS, routeInboundMessage, type MediaRouterDeps } from '../../src/ingress/media-router';

const ocr = (text: string, confidence: number): OcrPort => ({
  recognize: async () => ({ text, confidence }),
});
const stt = (text: string): TranscriptionPort => ({
  transcribe: async () => ({ text }),
});
const failingStt: TranscriptionPort = {
  transcribe: async () => {
    throw new Error('down');
  },
};
const deps = (overrides: Partial<MediaRouterDeps> = {}): MediaRouterDeps => ({
  ocr: ocr('', 0),
  transcription: stt(''),
  minConfidence: 0.4,
  ...overrides,
});

const file = { data: new Uint8Array([1, 2, 3]), mimeType: 'image/png' };

describe('routeInboundMessage', () => {
  it('passes text through', async () => {
    const routed = await routeInboundMessage({ type: 'text', text: 'hello' }, deps());
    expect(routed).toEqual({ kind: 'text', text: 'hello' });
  });

  it('prefixes forwarded text', async () => {
    const routed = await routeInboundMessage(
      { type: 'text', text: 'look', forwarded: true },
      deps(),
    );
    expect(routed.text).toContain('forwarded');
  });

  it('uses OCR text for images', async () => {
    const routed = await routeInboundMessage(
      { type: 'photo', file, caption: 'caption' },
      deps({ ocr: ocr('invoice 42', 0.9) }),
    );
    expect(routed.kind).toBe('image');
    expect(routed.text).toContain('caption');
    expect(routed.text).toContain('invoice 42');
  });

  it('returns a notice when OCR finds nothing', async () => {
    const routed = await routeInboundMessage({ type: 'photo', file }, deps({ ocr: ocr('', 0) }));
    expect(routed.text).toBe('');
    expect(routed.noticeKey).toBe(NOTICE_KEYS.noOcr);
  });

  it('uses transcription for voice', async () => {
    const routed = await routeInboundMessage(
      { type: 'voice', file: { data: new Uint8Array([1]), mimeType: 'audio/ogg' } },
      deps({ transcription: stt('spoken text') }),
    );
    expect(routed.kind).toBe('voice');
    expect(routed.text).toBe('spoken text');
  });

  it('returns a notice when transcription fails', async () => {
    const routed = await routeInboundMessage(
      { type: 'voice', file: { data: new Uint8Array([1]) } },
      deps({ transcription: failingStt }),
    );
    expect(routed.noticeKey).toBe(NOTICE_KEYS.noTranscription);
  });

  it('formats polls', async () => {
    const routed = await routeInboundMessage(
      {
        type: 'poll',
        poll: {
          question: 'Q?',
          options: ['a', 'b'],
          isAnonymous: true,
          allowsMultipleAnswers: false,
          type: 'quiz',
          correctOptionId: 1,
          totalVoterCount: 3,
        },
      },
      deps(),
    );
    expect(routed.kind).toBe('poll');
    expect(routed.text).toContain('QUIZ');
    expect(routed.text).toContain('b');
  });

  it('returns a no-OCR notice when the OCR backend throws', async () => {
    const routed = await routeInboundMessage(
      { type: 'photo', file },
      deps({
        ocr: {
          recognize: async () => {
            throw new Error('OCR gateway failed with status 500');
          },
        },
      }),
    );
    expect(routed.text).toBe('');
    expect(routed.noticeKey).toBe(NOTICE_KEYS.noOcr);
  });

  it('rejects unknown types with a notice', async () => {
    const routed = await routeInboundMessage({ type: 'sticker' }, deps());
    expect(routed.kind).toBe('unsupported');
    expect(routed.noticeKey).toBe(NOTICE_KEYS.unsupported);
  });
});
