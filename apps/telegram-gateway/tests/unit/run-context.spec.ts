import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createAgUiClient } from '../../src/agui/client';
import { MessageRenderer } from '../../src/egress/renderer';
import { runTurn } from '../../src/ingress/run-orchestrator';
import { FakeSender, MemSessionStore, MemTraceStore } from '../helpers';

type CapturedBody = { context?: Array<{ description?: string; value?: string }> };

let server: Server | undefined;
afterEach(async () => {
  await new Promise<void>((resolve) => {
    if (!server) return resolve();
    server.close(() => resolve());
  });
  server = undefined;
});

const captureBody = async (): Promise<{ url: string; body: Promise<CapturedBody> }> => {
  let resolveBody: (body: CapturedBody) => void = () => undefined;
  const body = new Promise<CapturedBody>((resolve) => {
    resolveBody = resolve;
  });
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8')) as CapturedBody);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(`data: ${JSON.stringify({ type: 'RUN_FINISHED' })}\n\n`);
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/run`, body };
};

describe('run context', () => {
  it('sends the current date and time as run context', async () => {
    const { url, body } = await captureBody();
    const renderer = new MessageRenderer({
      chatId: '1',
      agentName: 'A',
      sender: new FakeSender(),
      debounceMs: 5,
    });

    await runTurn(
      {
        agui: createAgUiClient(),
        session: new MemSessionStore(),
        traces: new MemTraceStore(),
        historyDepth: 5,
        timezone: 'Europe/Paris',
      },
      {
        traceId: 't1',
        threadId: '1:2',
        agentId: 'agent-a',
        agent: { agentId: 'agent-a', agentName: 'A', endpoint: url },
        userText: 'demain 18h',
        renderer,
        signal: new AbortController().signal,
      },
    );

    const entry = (await body).context?.find((c) => c.description === 'current_datetime');
    expect(entry?.value).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(entry?.value).toContain('Europe/Paris');
  });
});
