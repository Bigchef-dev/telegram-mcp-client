import { Mistral } from '@mistralai/mistralai';
import type {
  TranscriptionInput,
  TranscriptionPort,
  TranscriptionResult,
} from '@shared/ports/transcription';

/** Reuses the existing voice gateway (Mistral voxtral) — no second path. */
export class MistralTranscriptionAdapter implements TranscriptionPort {
  private readonly client: Mistral | null;

  constructor(
    apiKey: string | undefined = process.env.MISTRAL_API_KEY,
    private readonly model: string = 'voxtral-mini-latest',
  ) {
    this.client = apiKey ? new Mistral({ apiKey }) : null;
  }

  async transcribe(input: TranscriptionInput): Promise<TranscriptionResult> {
    if (!this.client) {
      throw new Error('MISTRAL_API_KEY is not configured for the voice gateway');
    }
    const file = new Blob([new Uint8Array(input.data)], {
      type: input.mimeType ?? 'audio/ogg',
    }) as unknown as File;
    const response = await this.client.audio.transcriptions.complete({
      model: this.model,
      file,
    });
    const text = typeof response === 'string' ? response : response.text;
    return { text: text.trim() };
  }
}
