export interface TranscriptionInput {
  data: Uint8Array;
  mimeType?: string;
}

export interface TranscriptionResult {
  text: string;
  language?: string;
}

/** Reuses the existing voice gateway (no second transcription path). */
export interface TranscriptionPort {
  transcribe(input: TranscriptionInput): Promise<TranscriptionResult>;
}
