import type { OcrPort } from '@shared/ports/ocr';
import type { TranscriptionPort } from '@shared/ports/transcription';
import { classifyInbound, type InboundPath } from '@shared/contracts/media-catalog';
import {
  formatPoll,
  mergeCaptionAndOcr,
  withForwardedPrefix,
  type PollSummary,
} from './text-resolver';

export interface InboundMessageInput {
  type: string;
  text?: string;
  caption?: string;
  forwarded?: boolean;
  file?: { data: Uint8Array; mimeType?: string };
  poll?: PollSummary;
}

export interface RoutedInbound {
  kind: InboundPath;
  /** Text handed to the agent; empty when `noticeKey` is set. */
  text: string;
  /** Catalogue key of the notice to translate at the edge. */
  noticeKey?: string;
}

export interface MediaRouterDeps {
  ocr: OcrPort;
  transcription: TranscriptionPort;
  minConfidence: number;
}

export const NOTICE_KEYS = {
  unsupported: 'media-unsupported',
  noOcr: 'media-no-ocr',
  noTranscription: 'media-no-transcription',
} as const;

/** Converts any inbound Telegram message into text or an explicit notice. */
export async function routeInboundMessage(
  input: InboundMessageInput,
  deps: MediaRouterDeps,
): Promise<RoutedInbound> {
  const kind = classifyInbound(input.type);

  switch (kind) {
    case 'text': {
      const text = (input.text ?? input.caption ?? '').trim();
      return text
        ? { kind, text: withForwardedPrefix(text, input.forwarded) }
        : { kind: 'unsupported', text: '', noticeKey: NOTICE_KEYS.unsupported };
    }
    case 'image': {
      if (!input.file) {
        return { kind, text: '', noticeKey: NOTICE_KEYS.noOcr };
      }
      let ocr;
      try {
        ocr = await deps.ocr.recognize({
          data: input.file.data,
          mimeType: input.file.mimeType,
        });
      } catch {
        return { kind, text: '', noticeKey: NOTICE_KEYS.noOcr };
      }
      const merged = mergeCaptionAndOcr(
        input.caption,
        ocr.confidence >= deps.minConfidence ? ocr.text : '',
      );
      return merged
        ? { kind, text: merged }
        : { kind, text: '', noticeKey: NOTICE_KEYS.noOcr };
    }
    case 'voice': {
      if (!input.file) {
        return { kind, text: '', noticeKey: NOTICE_KEYS.noTranscription };
      }
      try {
        const result = await deps.transcription.transcribe({
          data: input.file.data,
          mimeType: input.file.mimeType,
        });
        const text = result.text.trim();
        return text ? { kind, text } : { kind, text: '', noticeKey: NOTICE_KEYS.noTranscription };
      } catch {
        return { kind, text: '', noticeKey: NOTICE_KEYS.noTranscription };
      }
    }
    case 'poll': {
      if (!input.poll) {
        return { kind, text: '', noticeKey: NOTICE_KEYS.unsupported };
      }
      return { kind, text: formatPoll(input.poll) };
    }
    case 'forwarded': {
      const text = (input.text ?? '').trim();
      return text
        ? { kind, text }
        : { kind: 'unsupported', text: '', noticeKey: NOTICE_KEYS.unsupported };
    }
    case 'unsupported':
    default:
      return { kind: 'unsupported', text: '', noticeKey: NOTICE_KEYS.unsupported };
  }
}
