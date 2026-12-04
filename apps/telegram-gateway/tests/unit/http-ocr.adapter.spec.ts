import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpOcrAdapter } from '../../src/ingress/media/http-ocr.adapter';

const input = { data: new Uint8Array([1, 2, 3]), mimeType: 'image/png' };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('HttpOcrAdapter (tesseract-server)', () => {
  it('posts multipart options+file and reads data.stdout', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ data: { stdout: ' invoice 42 \n', exit: { code: 0 } } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const adapter = new HttpOcrAdapter('http://ocr:8884/tesseract', ['fra', 'eng']);
    const result = await adapter.recognize(input);

    expect(result).toEqual({ text: 'invoice 42', confidence: 1 });
    const calls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>;
    const init = calls[0]![1];
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(FormData);
    const form = init.body as FormData;
    expect(form.get('options')).toBe(JSON.stringify({ languages: ['fra', 'eng'] }));
    expect(form.get('file')).toBeTruthy();
  });

  it('also accepts a plain { text, confidence } response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ text: 'hello', confidence: 0.8 }), { status: 200 })),
    );
    const adapter = new HttpOcrAdapter('http://ocr/tesseract');
    await expect(adapter.recognize(input)).resolves.toEqual({ text: 'hello', confidence: 0.8 });
  });

  it('throws when tesseract exits non-zero', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ data: { stdout: '', exit: { code: 1 } } }), { status: 200 }),
      ),
    );
    const adapter = new HttpOcrAdapter('http://ocr/tesseract');
    await expect(adapter.recognize(input)).rejects.toThrow(/exit code 1/);
  });

  it('throws on an HTTP error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));
    const adapter = new HttpOcrAdapter('http://ocr/tesseract');
    await expect(adapter.recognize(input)).rejects.toThrow(/status 500/);
  });
});
