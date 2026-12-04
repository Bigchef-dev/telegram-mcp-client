import type { AgUiEvent } from '@shared/contracts/agui-events';

export interface RunRequest {
  endpoint: string;
  headers?: Record<string, string>;
  body: unknown;
  signal?: AbortSignal;
}

export interface AgUiClient {
  stream(req: RunRequest): AsyncGenerator<AgUiEvent>;
}

const parseSseBlock = (block: string): AgUiEvent | null => {
  const data = block
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trimStart())
    .join('\n')
    .trim();
  if (!data) return null;
  try {
    const parsed = JSON.parse(data) as unknown;
    if (parsed !== null && typeof parsed === 'object' && typeof (parsed as { type?: unknown }).type === 'string') {
      return parsed as AgUiEvent;
    }
    return null;
  } catch {
    return null;
  }
};

/** AG-UI SSE client adapter (protocol-only; no agent SDK dependency). */
export const createAgUiClient = (): AgUiClient => ({
  async *stream(req: RunRequest): AsyncGenerator<AgUiEvent> {
    const response = await fetch(req.endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'text/event-stream',
        ...(req.headers ?? {}),
      },
      body: JSON.stringify(req.body),
      signal: req.signal,
    });
    if (!response.ok || !response.body) {
      throw new Error(`AG-UI request failed with status ${response.status}`);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let boundary = buffer.indexOf('\n\n');
        while (boundary >= 0) {
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const event = parseSseBlock(block);
          if (event) yield event;
          boundary = buffer.indexOf('\n\n');
        }
      }
    } finally {
      reader.releaseLock();
    }
  },
});
