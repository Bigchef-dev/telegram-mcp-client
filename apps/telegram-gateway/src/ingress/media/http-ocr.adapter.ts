import type { OcrInput, OcrPort, OcrResult } from '@shared/ports/ocr';

interface OcrGatewayResponse {
  text?: unknown;
  confidence?: unknown;
}

/**
 * Calls a remote OCR gateway declared through `gateway.ocr.endpoint`.
 * The gateway receives the raw image bytes and returns `{ text, confidence }`.
 */
export class HttpOcrAdapter implements OcrPort {
  constructor(private readonly endpoint: string) {}

  async recognize(input: OcrInput): Promise<OcrResult> {
    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers: { 'content-type': input.mimeType ?? 'application/octet-stream' },
      body: new Uint8Array(input.data),
    });
    if (!response.ok) {
      throw new Error(`OCR gateway failed with status ${response.status}`);
    }
    const payload = (await response.json()) as OcrGatewayResponse;
    const text = typeof payload.text === 'string' ? payload.text.trim() : '';
    const confidence =
      typeof payload.confidence === 'number' ? payload.confidence : text.length > 0 ? 1 : 0;
    return { text, confidence };
  }
}
