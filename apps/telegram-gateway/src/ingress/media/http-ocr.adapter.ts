import type { OcrInput, OcrPort, OcrResult } from '@shared/ports/ocr';

interface OcrServerResponse {
  data?: {
    stdout?: unknown;
    exit?: { code?: unknown };
  };
  text?: unknown;
  confidence?: unknown;
}

/**
 * Calls a remote OCR service (for example `hertzg/tesseract-server`) declared
 * through `gateway.ocr.endpoint`. The image is posted as a multipart request
 * with `options` (languages) and `file` fields; the response is read from
 * `data.stdout` (tesseract-server) or a plain `text` field.
 */
export class HttpOcrAdapter implements OcrPort {
  constructor(
    private readonly endpoint: string,
    private readonly languages: string[] = ['eng', 'fra'],
  ) {}

  async recognize(input: OcrInput): Promise<OcrResult> {
    const form = new FormData();
    form.append('options', JSON.stringify({ languages: this.languages }));
    form.append(
      'file',
      new Blob([new Uint8Array(input.data)], { type: input.mimeType ?? 'application/octet-stream' }),
      'image',
    );

    const response = await fetch(this.endpoint, { method: 'POST', body: form });
    if (!response.ok) {
      throw new Error(`OCR gateway failed with status ${response.status}`);
    }

    const payload = (await response.json()) as OcrServerResponse;
    const exitCode = payload.data?.exit?.code;
    if (typeof exitCode === 'number' && exitCode !== 0) {
      throw new Error(`OCR gateway failed with exit code ${exitCode}`);
    }

    const raw =
      typeof payload.data?.stdout === 'string'
        ? payload.data.stdout
        : typeof payload.text === 'string'
          ? payload.text
          : '';
    const text = raw.trim();
    const confidence =
      typeof payload.confidence === 'number' ? payload.confidence : text.length > 0 ? 1 : 0;
    return { text, confidence };
  }
}
