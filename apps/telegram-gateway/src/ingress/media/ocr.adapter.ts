import { spawn } from 'node:child_process';
import type { OcrPort, OcrResult, OcrInput } from '@shared/ports/ocr';
import { createLogger } from '@shared/logging/logger';

const logger = createLogger('ocr-adapter');

const runTesseract = (data: Uint8Array, language: string): Promise<string> =>
  new Promise((resolve, reject) => {
    const child = spawn('tesseract', ['stdin', 'stdout', '-l', language], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(Buffer.concat(out).toString('utf8').trim());
      else reject(new Error(Buffer.concat(err).toString('utf8').trim() || `tesseract exited ${code}`));
    });
    child.stdin.end(Buffer.from(data));
  });

/**
 * Local OCR gateway. Uses the system `tesseract` binary; when it is unavailable
 * (or `engine` is `tesseract-js`) it degrades to an empty result so ingress can
 * surface an explicit "no readable text" notice instead of crashing.
 */
export class LocalOcrAdapter implements OcrPort {
  constructor(
    private readonly engine: 'tesseract' | 'tesseract-js' = 'tesseract',
    private readonly language = 'eng',
  ) {}

  async recognize(input: OcrInput): Promise<OcrResult> {
    if (this.engine !== 'tesseract') {
      logger.warn({ engine: this.engine }, 'tesseract-js engine not bundled; returning empty OCR');
      return { text: '', confidence: 0 };
    }
    try {
      const text = await runTesseract(input.data, this.language);
      return text.length > 0 ? { text, confidence: 1 } : { text: '', confidence: 0 };
    } catch (error) {
      logger.warn({ error }, 'local OCR unavailable');
      return { text: '', confidence: 0 };
    }
  }
}
