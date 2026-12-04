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
  /** Text handed to the agent; empty when `notice` is set. */
  text: string;
  notice?: string;
}

export interface MediaRouterDeps {
  ocr: OcrPort;
  transcription: TranscriptionPort;
  minConfidence: number;
}

export const NOTICES = {
  unsupported: 'This message type is not supported yet. Please send text, voice, an image, or a poll.',
  noOcr: 'I could not read any text from that image. Please add a caption or send the text directly.',
  noTranscription: 'I could not transcribe that voice message. Please try again or send text.',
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
        : { kind: 'unsupported', text: '', notice: NOTICES.unsupported };
    }
    case 'image': {
      if (!input.file) {
        return { kind, text: '', notice: NOTICES.noOcr };
      }
      const ocr = await deps.ocr.recognize({
        data: input.file.data,
        mimeType: input.file.mimeType,
      });
      const merged = mergeCaptionAndOcr(
        input.caption,
        ocr.confidence >= deps.minConfidence ? ocr.text : '',
      );
      return merged
        ? { kind, text: merged }
        : { kind, text: '', notice: NOTICES.noOcr };
    }
    case 'voice': {
      if (!input.file) {
        return { kind, text: '', notice: NOTICES.noTranscription };
      }
      try {
        const result = await deps.transcription.transcribe({
          data: input.file.data,
          mimeType: input.file.mimeType,
        });
        const text = result.text.trim();
        return text ? { kind, text } : { kind, text: '', notice: NOTICES.noTranscription };
      } catch {
        return { kind, text: '', notice: NOTICES.noTranscription };
      }
    }
    case 'poll': {
      if (!input.poll) {
        return { kind, text: '', notice: NOTICES.unsupported };
      }
      return { kind, text: formatPoll(input.poll) };
    }
    case 'forwarded': {
      const text = (input.text ?? '').trim();
      return text
        ? { kind, text }
        : { kind: 'unsupported', text: '', notice: NOTICES.unsupported };
    }
    case 'unsupported':
    default:
      return { kind: 'unsupported', text: '', notice: NOTICES.unsupported };
  }
}
