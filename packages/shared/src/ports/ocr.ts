export interface OcrInput {
  data: Uint8Array;
  mimeType?: string;
}

export interface OcrResult {
  text: string;
  /** 0..1 confidence; 0 when nothing usable was extracted. */
  confidence: number;
}

/** Local OCR gateway used by ingress to turn images into text. */
export interface OcrPort {
  recognize(input: OcrInput): Promise<OcrResult>;
}
