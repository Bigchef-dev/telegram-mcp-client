import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface MockSseOptions {
  events: unknown[];
  delayMs?: number;
  hang?: boolean;
}

export interface MockSse {
  url: string;
  close(): Promise<void>;
  server: Server;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export async function startMockSse(options: MockSseOptions): Promise<MockSse> {
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    void (async () => {
      for (const event of options.events) {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
        if (options.delayMs) await sleep(options.delayMs);
      }
      if (!options.hang) res.end();
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/run`,
    server,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
