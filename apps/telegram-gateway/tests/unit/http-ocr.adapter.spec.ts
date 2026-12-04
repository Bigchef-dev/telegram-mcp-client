import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpOcrAdapter } from '../../src/ingress/media/http-ocr.adapter';

const input = { data: new Uint8Array([1, 2, 3]), mimeType: 'image/png' };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('HttpOcrAdapter', () => {
  it('posts the image and returns text + confidence', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ text: ' invoice 42 ', confidence: 0.92 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const adapter = new HttpOcrAdapter('http://ocr:8080/ocr');
    const result = await adapter.recognize(input);
    expect(result).toEqual({ text: 'invoice 42', confidence: 0.92 });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://ocr:8080/ocr',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('throws on a gateway error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));
    const adapter = new HttpOcrAdapter('http://ocr:8080/ocr');
    await expect(adapter.recognize(input)).rejects.toThrow(/status 500/);
  });
});
