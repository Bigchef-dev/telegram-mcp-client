import 'dotenv/config';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import type { OutboundMessageInstruction } from '@shared/contracts/telegram-outbound';
import { createLogger } from '@shared/logging/logger';
import {
  SystemConfigError,
  formatConfigError,
  loadSystemConfig,
  type AgentDefinition,
  type SystemConfig,
} from '@shared/config';
import {
  createAgentFromDefinition,
  isSupportedModel,
  resolveAgentDefinition,
} from './agents/factory';
import { LibSqlMemoryAdapter } from './memory/memory.adapter';
import { withRunContext, type RunContextEntry } from './prompt/context';
import { closeMcpRuntime, createMcpRuntime, type McpRuntime } from './mcp/client';

const logger = createLogger('mastra-server');

const PORT = Number(process.env.MASTRA_PORT ?? 4111);
const MAX_TOKENS = Number(process.env.MAX_TOKENS ?? 1024);
const CONCISE_INSTRUCTION =
  'Keep answers concise; prefer under ~1500 characters unless the user asks for more.';

const memory = new LibSqlMemoryAdapter();
/** Extra directive appended to every agent's instructions. */
const instructions = CONCISE_INSTRUCTION;

let systemConfig: SystemConfig;
let mcpRuntime: McpRuntime;
let startupFailed = false;
try {
  systemConfig = loadSystemConfig().config;
  const unsupported = systemConfig.mastra.agents.filter((agent) => !isSupportedModel(agent.model));
  if (unsupported.length > 0) {
    throw new Error(
      `unsupported model provider for agent(s): ${unsupported.map((a) => `${a.id} (${a.model})`).join(', ')}`,
    );
  }
  if (!resolveAgentDefinition(systemConfig)) {
    throw new Error('defaultAgent does not reference a declared agent');
  }
} catch (error) {
  if (error instanceof SystemConfigError) {
    console.error(formatConfigError(error));
  } else {
    console.error(error instanceof Error ? error.message : String(error));
  }
  startupFailed = true;
  process.exitCode = 1;
}

if (!startupFailed) {
  try {
    mcpRuntime = await createMcpRuntime(systemConfig!);
  } catch (error) {
    logger.error(
      { error: error instanceof Error ? error.message : String(error) },
      'MCP servers unavailable; continuing without MCP tools',
    );
    mcpRuntime = { client: null, tools: {} };
  }
}

interface RunInput {
  threadId?: string;
  runId?: string;
  agentId?: string;
  messages?: Array<{ role?: string; content?: string }>;
  context?: RunContextEntry[];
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
  agentId?: string,
  context?: RunInput['context'],
): Promise<{ answer: string; outbound: OutboundMessageInstruction[]; agent: AgentDefinition }> => {
  const definition = resolveAgentDefinition(systemConfig, agentId);
  if (!definition) {
    throw new Error(`Unknown agent "${agentId ?? systemConfig.mastra.defaultAgent}"`);
  }
  if (!process.env.MISTRAL_API_KEY) {
    throw new Error('MISTRAL_API_KEY is required to run the Mastra agent');
  }
  if (!text.trim()) {
    return { answer: 'Hello!', outbound: [], agent: definition };
  }

  const outbound: OutboundMessageInstruction[] = [];
  const agent = createAgentFromDefinition(definition, {
    memory: memory.getMemory(definition.id),
    traceId,
    threadId,
    instructions,
    mcpTools: mcpRuntime.tools,
    onOutbound: (instruction) => outbound.push(instruction),
  });

  const result = await agent.generateVNext([{ role: 'user', content: withRunContext(text, context) }], {
    memory: { thread: threadId, resource: threadId },
    maxSteps: 5,
  });

  return { answer: result.text, outbound, agent: definition };
};

const handleRun = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
  const raw = await readBody(req);
  const input = raw ? (JSON.parse(raw) as RunInput) : {};
  const threadId = input.threadId ?? '0:0';
  const runId = input.runId ?? randomUUID();
  const text = lastUserText(input.messages);

  const { answer, outbound, agent } = await runAgent(threadId, runId, text, input.agentId, input.context);

  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  });

  sse(res, { type: 'RUN_STARTED', threadId, runId, agentId: agent.id });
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
  logger.info({ threadId, runId, agent: agent.id, outbound: outbound.length }, 'run finished');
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
  for (const agent of systemConfig.mastra.agents) {
    await memory.getMemory(agent.id).deleteThread(threadId);
  }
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
  if (req.method === 'GET' && req.url === '/agents') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({
        defaultAgent: systemConfig.mastra.defaultAgent,
        agents: systemConfig.mastra.agents.map((agent) => ({
          id: agent.id,
          name: agent.name,
          model: agent.model,
          allowedRoles: agent.allowedRoles,
        })),
      }),
    );
    return;
  }
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok' }));
    return;
  }
  res.writeHead(404).end();
});

if (!startupFailed) {
  server.listen(PORT, () => {
    logger.info(
      { port: PORT, mcpServers: systemConfig.mastra.mcpServers.length },
      'mastra-server listening',
    );
  });

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');
    await closeMcpRuntime(mcpRuntime).catch((error: unknown) => {
      logger.error({ error: error instanceof Error ? error.message : String(error) }, 'MCP shutdown failed');
    });
    server.close();
    server.closeAllConnections();
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}
