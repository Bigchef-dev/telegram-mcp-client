import 'dotenv/config';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';

/**
 * F001 Mastra AG-UI endpoint (development stub).
 *
 * Production wiring uses `@ag-ui/mastra` to adapt a Mastra agent to the AG-UI
 * protocol. This stub implements the AG-UI SSE wire contract so the gateway can
 * be validated end-to-end, and applies the concise-response instruction (FR-012).
 */
const PORT = Number(process.env.MASTRA_PORT ?? 4111);
const CONCISE_INSTRUCTION =
  'Keep answers concise; prefer under ~1500 characters unless the user asks for more.';
const MAX_TOKENS = Number(process.env.MAX_TOKENS ?? 1024);

interface RunInput {
  threadId?: string;
  runId?: string;
  messages?: Array<{ role?: string; content?: string }>;
}

const readBody = (req: IncomingMessage): Promise<string> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });

const sse = (res: ServerResponse, event: unknown): void => {
  res.write(`data: ${JSON.stringify(event)}\n\n`);
};

const handleRun = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
  const raw = await readBody(req);
  const input = raw ? (JSON.parse(raw) as RunInput) : {};
  const lastUser = [...(input.messages ?? [])].reverse().find((m) => m.role === 'user');
  const text = lastUser?.content ?? '';

  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  });

  sse(res, { type: 'RUN_STARTED', threadId: input.threadId, runId: input.runId ?? randomUUID() });
  sse(res, { type: 'ACTIVITY_DELTA', activityType: 'thinking', content: CONCISE_INSTRUCTION });
  sse(res, { type: 'TOOL_CALL_START', toolCallId: 'tool-1', toolCallName: 'noop' });
  sse(res, { type: 'TOOL_CALL_END', toolCallId: 'tool-1', result: { ok: true } });

  const answer = text.length > 0 ? `Echo: ${text}`.slice(0, MAX_TOKENS * 4) : 'Hello!';
  for (const char of answer) {
    sse(res, { type: 'TEXT_MESSAGE_CONTENT', messageId: 'msg-1', delta: char });
  }
  sse(res, { type: 'STATE_DELTA', delta: [{ op: 'add', path: '/lastAnswer', value: answer }] });
  sse(res, { type: 'RUN_FINISHED', threadId: input.threadId, runId: input.runId });
  res.end();
};

const server = createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/run') {
    void handleRun(req, res).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: message }));
    });
    return;
  }
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok' }));
    return;
  }
  res.writeHead(404).end();
});

server.listen(PORT, () => {
  console.log(`mastra-server listening on :${PORT}`);
});
