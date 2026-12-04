import 'dotenv/config';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import type { OutboundMessageInstruction } from '@shared/contracts/telegram-outbound';
import { createLogger } from '@shared/logging/logger';
import { createPollAgent, POLL_INSTRUCTION } from './agents/poll.agent';
import { LibSqlMemoryAdapter } from './memory/memory.adapter';

const logger = createLogger('mastra-server');

const PORT = Number(process.env.MASTRA_PORT ?? 4111);
const MAX_TOKENS = Number(process.env.MAX_TOKENS ?? 1024);
const AGENT_NAME = process.env.AGENT_NAME ?? 'Agent';
const AGENT_MEMORY_KEY = 'poll-telegram-assistant';
const CONCISE_INSTRUCTION =
  'Keep answers concise; prefer under ~1500 characters unless the user asks for more.';

const memory = new LibSqlMemoryAdapter();
/** Adds the concise-response directive to the agent instructions (FR-012). */
const instructions = `${POLL_INSTRUCTION}\n${CONCISE_INSTRUCTION}`;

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

const lastUserText = (messages: RunInput['messages']): string => {
  const last = [...(messages ?? [])].reverse().find((m) => m.role === 'user');
  return typeof last?.content === 'string' ? last.content : '';
};

/** Generates a real Mastra answer (with tool-driven outbound instructions). */
const runAgent = async (
  threadId: string,
  traceId: string,
  text: string,
): Promise<{ answer: string; outbound: OutboundMessageInstruction[] }> => {
  if (!process.env.MISTRAL_API_KEY) {
    throw new Error('MISTRAL_API_KEY is required to run the Mastra agent');
  }
  if (!text.trim()) {
    return { answer: 'Hello!', outbound: [] };
  }

  const outbound: OutboundMessageInstruction[] = [];
  const agent = createPollAgent({
    memory: memory.getMemory(AGENT_MEMORY_KEY),
    traceId,
    threadId,
    instructions,
    onOutbound: (instruction) => outbound.push(instruction),
  });

  const result = await agent.generateVNext([{ role: 'user', content: text }], {
    memory: { thread: threadId, resource: threadId },
    maxSteps: 5,
  });

  return { answer: result.text, outbound };
};

const handleRun = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
  const raw = await readBody(req);
  const input = raw ? (JSON.parse(raw) as RunInput) : {};
  const threadId = input.threadId ?? '0:0';
  const runId = input.runId ?? randomUUID();
  const text = lastUserText(input.messages);

  const { answer, outbound } = await runAgent(threadId, runId, text);

  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  });

  sse(res, { type: 'RUN_STARTED', threadId, runId });
  sse(res, { type: 'ACTIVITY_DELTA', activityType: 'thinking', content: CONCISE_INSTRUCTION });

  for (const instruction of outbound) {
    sse(res, { type: 'CUSTOM', name: 'telegram.outbound', value: instruction });
  }

  const bounded = answer.slice(0, MAX_TOKENS * 4);
  for (const char of bounded) {
    sse(res, { type: 'TEXT_MESSAGE_CONTENT', messageId: 'msg-1', delta: char });
  }
  sse(res, { type: 'STATE_DELTA', delta: [{ op: 'add', path: '/lastAnswer', value: bounded }] });
  sse(res, { type: 'RUN_FINISHED', threadId, runId });
  res.end();
  logger.info({ threadId, runId, agent: AGENT_NAME, outbound: outbound.length }, 'run finished');
};

const handleClear = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
  const raw = await readBody(req);
  const input = raw ? (JSON.parse(raw) as { threadId?: string }) : {};
  const threadId = input.threadId;
  if (!threadId) {
    res.writeHead(400, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'threadId is required' }));
    return;
  }
  await memory.getMemory(AGENT_MEMORY_KEY).deleteThread(threadId);
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok: true }));
};

const server = createServer((req, res) => {
  const route = (handler: () => Promise<void>): void => {
    void handler().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      logger.error({ error: message, url: req.url }, 'request failed');
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: message }));
    });
  };

  if (req.method === 'POST' && req.url === '/run') {
    route(() => handleRun(req, res));
    return;
  }
  if (req.method === 'POST' && req.url === '/clear') {
    route(() => handleClear(req, res));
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
  logger.info({ port: PORT }, 'mastra-server listening');
});
