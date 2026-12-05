import 'dotenv/config';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import {
  TELEGRAM_CLIENT_TOOL_EVENT,
  TELEGRAM_HITL_EVENT,
} from '@shared/contracts/agui-events';
import {
  CLIENT_TOOL_DEFINITIONS,
  type PendingClientTool,
} from '@shared/contracts/client-tools';
import { createClientTools, isClientExecutedTool } from './tools/client-tools';
import type { A2aRecord } from '@shared/contracts/run-trace';
import { createLogger } from '@shared/logging/logger';
import {
  SystemConfigError,
  formatConfigError,
  loadSystemConfig,
  type AgentDefinition,
  type RemoteAgentDefinition,
  type SystemConfig,
} from '@shared/config';
import { canUseAgent, effectiveServers, exposedHitlTools } from '@shared/access/policy';
import { resolveAccess } from '@shared/access/resolve';
import { HitlDecisionSchema, type HitlDecision, type HitlSuspensionKind } from '@shared/hitl/protocol';
import {
  createAgentFromDefinition,
  delegationToolId,
  isSupportedModel,
  resolveAgentDefinition,
  type DelegationToolSpec,
} from './agents/factory';
import type { HitlRuntime } from './tools/hitl.tool';
import { HitlRegistry } from './hitl/registry';
import { describeApprovalRequest } from './hitl/approval-summary';
import { hasToolResults, toMastraMessages } from './agents/transcript';
import { A2ARuntime, type RemoteTarget } from './a2a/runtime';
import { AuthError, authenticateRequest, assertDecisionOwner, readBearer } from './auth/verify';
import { LibSqlMemoryAdapter } from './memory/memory.adapter';
import { withRunContext, type RunContextEntry } from './prompt/context';
import { createMcpRuntime, bareToolName, type McpRuntime } from './mcp/client';
import type { VerifiedClaims } from '@shared/auth/claims';

const logger = createLogger('mastra-server');

const PORT = Number(process.env.MASTRA_PORT ?? 4111);
const CONCISE_INSTRUCTION =
  'Keep answers concise; prefer under ~1500 characters unless the user asks for more.';

const memory = new LibSqlMemoryAdapter();
const instructions = CONCISE_INSTRUCTION;

let systemConfig: SystemConfig;
let mcpRuntime: McpRuntime;
let registry: HitlRegistry;
const a2a = new A2ARuntime();
let startupFailed = false;

try {
  const loaded = loadSystemConfig();
  systemConfig = loaded.config;
  loaded.warnings.forEach((warning) => logger.warn(warning));
  const unsupported = systemConfig.mastra.agents.filter(
    (agent) => agent.type === 'mastra-local' && !isSupportedModel(agent.model),
  );
  if (unsupported.length > 0) {
    throw new Error(
      `unsupported model provider for agent(s): ${unsupported
        .map((agent) => (agent.type === 'mastra-local' ? `${agent.id} (${agent.model})` : agent.id))
        .join(', ')}`,
    );
  }
  if (!resolveAgentDefinition(systemConfig)) {
    throw new Error('defaultAgent does not reference a declared agent');
  }
  if (systemConfig.gateway.auth && !systemConfig.gateway.auth.jwtSecret) {
    throw new Error('gateway.auth.jwtSecret resolved to an empty value');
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
  registry = new HitlRegistry(systemConfig!.gateway.hitlTtlSeconds, (suspension) =>
    logger.warn(
      { suspensionId: suspension.suspensionId, kind: suspension.kind, threadId: suspension.threadId },
      'human validation expired',
    ),
  );
  try {
    mcpRuntime = await createMcpRuntime(systemConfig!);
    if (mcpRuntime.unavailable.length > 0) {
      logger.warn({ unavailable: mcpRuntime.unavailable }, 'MCP servers unavailable; continuing');
    }
  } catch (error) {
    logger.error(
      { error: error instanceof Error ? error.message : String(error) },
      'MCP servers unavailable; continuing without MCP tools',
    );
    mcpRuntime = await createMcpRuntime({ ...systemConfig!, mastra: { ...systemConfig!.mastra, mcpServers: [] } });
  }
  logger.info(
    {
      agents: systemConfig!.mastra.agents.length,
      integrations: systemConfig!.mastra.mcpServers.length,
      roles: Object.keys(systemConfig!.accessControl?.roles ?? {}).length,
      bots: systemConfig!.mastra.agents.filter((agent) => agent.telegram).length,
    },
    'effective configuration',
  );
}

interface RunMessage {
  id?: string;
  role?: string;
  content?: string;
  toolCallId?: string;
  toolName?: string;
  toolCalls?: Array<{ id: string; name: string; args: unknown }>;
  error?: string;
}

interface RunInput {
  threadId?: string;
  runId?: string;
  agentId?: string;
  messages?: RunMessage[];
  context?: RunContextEntry[];
  tools?: Array<string | { name: string; description: string; parameters: Record<string, unknown> }>;
}

const readBody = (req: IncomingMessage): Promise<string> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });

const sse = (res: ServerResponse, event: unknown): void => {
  if (res.writableEnded) return;
  res.write(`data: ${JSON.stringify(event)}\n\n`);
};

const lastUserText = (messages: RunInput['messages']): string => {
  const last = [...(messages ?? [])].reverse().find((m) => m.role === 'user');
  return typeof last?.content === 'string' ? last.content : '';
};

const json = (res: ServerResponse, status: number, body: unknown): void => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

const GENERIC_FORBIDDEN = 'You are not allowed to use this agent.';

const authSecret = (): string | undefined =>
  systemConfig.gateway.auth?.jwtSecret ?? process.env.INTERNAL_JWT_SECRET;

const targetsOf = (definition: AgentDefinition): RemoteTarget[] => {
  if (definition.type === 'a2a-remote') return [];
  const peers = definition.a2aPeers
    .filter((peer) => peer.verifyKeyEnv !== undefined)
    .map((peer) => ({
      id: peer.id,
      agentCardUrl: peer.agentCardUrl,
      verifyKeyEnv: peer.verifyKeyEnv!,
      timeoutMs: peer.timeoutMs,
      propagateUserJwt: peer.propagateUserJwt,
    }));
  const catalogue = definition.subAgents
    .map((id) => systemConfig.mastra.agents.find((agent) => agent.id === id))
    .filter((agent): agent is RemoteAgentDefinition => agent?.type === 'a2a-remote')
    .map((agent) => ({
      id: agent.id,
      agentCardUrl: agent.agentCardUrl,
      verifyKeyEnv: agent.verifyKeyEnv,
      timeoutMs: agent.timeoutMs,
      propagateUserJwt: agent.propagateUserJwt,
    }));
  return [...catalogue, ...peers];
};

const remoteRun = async (
  definition: RemoteAgentDefinition,
  text: string,
  res: ServerResponse,
  claims: VerifiedClaims | null,
  traceId: string,
  suspend: (kind: HitlSuspensionKind, prompt: string, options?: string[]) => Promise<HitlDecision>,
  signal: AbortSignal,
): Promise<{ answer: string; records: A2aRecord[] }> => {
  const target: RemoteTarget = {
    id: definition.id,
    agentCardUrl: definition.agentCardUrl,
    verifyKeyEnv: definition.verifyKeyEnv,
    timeoutMs: definition.timeoutMs,
    propagateUserJwt: definition.propagateUserJwt,
  };
  const bearer = res.req.headers.authorization?.replace(/^Bearer\s+/i, '');
  const records: A2aRecord[] = [];
  let outcome = await a2a.delegate(target, text, {
    traceId,
    ...(definition.propagateUserJwt && bearer ? { token: bearer } : {}),
    signal,
  });
  records.push(outcome.record);
  sse(res, { type: 'CUSTOM', name: 'telegram.a2a', value: outcome.record });

  let taskId = outcome.taskId;
  let guard = 0;
  while (outcome.state === 'input-required' && guard < 5) {
    guard += 1;
    const options = outcome.text ? outcome.text.split('\n').filter((line) => line.trim().length > 0).slice(0, 10) : [];
    const decision = await suspend(
      options.length >= 2 ? 'select' : 'confirm',
      outcome.text || 'The remote agent needs your input.',
      options.length >= 2 ? options : undefined,
    );
    if (decision.decision === 'deny') break;
    const answer = decision.value ?? (decision.decision === 'approve' ? 'approved' : 'declined');
    outcome = await a2a.delegate(target, answer, {
      traceId,
      ...(definition.propagateUserJwt && bearer ? { token: bearer } : {}),
      ...(taskId ? { taskId } : {}),
      signal,
    });
    records.push(outcome.record);
    sse(res, { type: 'CUSTOM', name: 'telegram.a2a', value: outcome.record });
    taskId = outcome.taskId ?? taskId;
  }

  const answer =
    outcome.text ||
    (outcome.state === 'completed' ? '' : `Remote agent finished with state "${outcome.state}".`);
  return { answer, records };
};

const handleRun = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
  const claims = await authenticateRequest(req, authSecret());
  const raw = await readBody(req);
  const input = raw ? (JSON.parse(raw) as RunInput) : {};
  const threadId = input.threadId ?? '0:0';
  const runId = input.runId ?? randomUUID();
  const text = lastUserText(input.messages);

  const definition = resolveAgentDefinition(systemConfig, input.agentId ?? claims?.agentId);
  if (!definition) {
    json(res, 404, { error: 'unknown agent' });
    return;
  }

  const decision = claims ? resolveAccess(systemConfig, claims.sub) : null;
  if (decision && !canUseAgent(systemConfig, decision, definition.id)) {
    json(res, 403, { error: GENERIC_FORBIDDEN });
    return;
  }

  const nativeToolNames = CLIENT_TOOL_DEFINITIONS.filter((tool) => tool.mode === 'client').map(
    (tool) => tool.name,
  );
  const allowedTools = new Set<string>([...nativeToolNames, ...exposedHitlTools(systemConfig, definition.id)]);
  const requestedNames = (input.tools ?? []).map((tool) =>
    typeof tool === 'string' ? tool : tool.name,
  );
  const effectiveToolNames = requestedNames.length > 0 ? requestedNames : [...allowedTools];
  if (effectiveToolNames.some((tool) => !allowedTools.has(tool))) {
    json(res, 400, { error: 'requested an interaction tool that is not allowed for this agent' });
    return;
  }
  const clientToolNames = effectiveToolNames.filter((name) => isClientExecutedTool(name));

  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  });
  sse(res, { type: 'RUN_STARTED', threadId, runId, agentId: definition.id });
  sse(res, { type: 'ACTIVITY_DELTA', activityType: 'thinking', content: CONCISE_INSTRUCTION });

  const pendingClientTools: PendingClientTool[] = [];
  const startedToolCalls = new Set<string>();
  const controller = new AbortController();
  req.on('close', () => controller.abort());

  const suspend = async (
    kind: HitlSuspensionKind,
    prompt: string,
    options?: string[],
    summary?: string,
    context?: Array<{ label: string; value: string }>,
  ): Promise<HitlDecision> => {
    const suspension = registry.create({
      kind,
      threadId,
      userId: claims?.sub ?? 'service',
      agentId: definition.id,
    });
    sse(res, {
      type: 'CUSTOM',
      name: TELEGRAM_HITL_EVENT,
      value: {
        suspensionId: suspension.suspensionId,
        kind,
        prompt,
        ...(options ? { options } : {}),
        ...(summary ? { summary } : {}),
        ...(context ? { context } : {}),
        threadId,
        agentId: definition.id,
        expiresAt: suspension.expiresAt.toISOString(),
      },
    });
    return suspension.decision;
  };

  const hitl: HitlRuntime = {
    requestConfirm: async ({ prompt, detail, summary, context }) =>
      (
        await suspend(
          'confirm',
          detail ? `${prompt}\n\n${detail}` : prompt,
          undefined,
          summary,
          context,
        )
      ).decision === 'approve',
    requestSelect: async ({ prompt, options, summary, context }) => {
      const resolved = await suspend('select', prompt, options, summary, context);
      return resolved.value ?? options[0] ?? '';
    },
  };

  let answer = '';
  try {
    if (definition.type === 'a2a-remote') {
      const remote = await remoteRun(definition, text, res, claims, runId, suspend, controller.signal);
      answer = remote.answer;
      sse(res, { type: 'TEXT_MESSAGE_CONTENT', messageId: 'msg-1', delta: answer });
    } else if (!text.trim()) {
      answer = 'Hello!';
      sse(res, { type: 'TEXT_MESSAGE_CONTENT', messageId: 'msg-1', delta: answer });
    } else {
      if (!process.env.MISTRAL_API_KEY) {
        throw new Error('MISTRAL_API_KEY is required to run the Mastra agent');
      }
      const servers = decision
        ? effectiveServers(systemConfig, decision, definition.id)
        : definition.mcpServers;
      const selection = await mcpRuntime.forAgent(servers, {
        ...(readBearer(req) ? { token: readBearer(req)! } : {}),
        traceId: runId,
      });

      const approvalRequired = new Set<string>();
      for (const serverId of servers) {
        const server = systemConfig.mastra.mcpServers.find((candidate) => candidate.id === serverId);
        for (const tool of server?.requireApprovalTools ?? []) {
          approvalRequired.add(`${serverId}_${tool}`);
        }
      }

      const delegationTools: DelegationToolSpec[] = targetsOf(definition).map((target) => ({
        id: delegationToolId(target.id),
        targetId: target.id,
        targetName: target.id,
        execute: async (message: string) => {
          const outcome = await a2a.delegate(target, message, {
            traceId: runId,
            ...(target.propagateUserJwt && readBearer(req) ? { token: readBearer(req)! } : {}),
          });
          sse(res, { type: 'CUSTOM', name: 'telegram.a2a', value: outcome.record });
          return outcome.text || `Remote agent finished with state "${outcome.state}".`;
        },
      }));

      const agent = createAgentFromDefinition(definition, {
        memory: memory.getMemory(definition.id),
        traceId: runId,
        threadId,
        instructions,
        mcpTools: selection.tools,
        allowedServers: servers,
        approvalRequired,
        requestApproval: async (toolName, args) => {
          const serverId = servers.find((id) => toolName.startsWith(`${id}_`)) ?? 'integration';
          const bare = bareToolName(serverId, toolName);
          const card = describeApprovalRequest(bare, serverId, args);
          const result = await suspend('confirm', card.prompt, undefined, card.summary, card.context);
          return result.decision === 'approve';
        },
        hitl,
        delegationTools,
      });

      try {
        const useTranscript = hasToolResults(input.messages ?? []);
        const messages = useTranscript
          ? toMastraMessages(input.messages ?? [])
          : [{ role: 'user', content: withRunContext(text, input.context) }];
        const output = await agent.streamVNext(messages as never, {
          memory: { thread: threadId, resource: threadId },
          maxSteps: 5,
          clientTools: createClientTools(clientToolNames) as never,
        });
        const reader = output.fullStream.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = value as { type: string; payload?: Record<string, unknown> };
          if (chunk.type === 'text-delta') {
            const delta = String(chunk.payload?.text ?? '');
            if (delta) {
              answer += delta;
              sse(res, { type: 'TEXT_MESSAGE_CONTENT', messageId: 'msg-1', delta });
            }
          } else if (chunk.type === 'tool-call') {
            const toolCallId = String(chunk.payload?.toolCallId ?? '');
            const toolCallName = String(chunk.payload?.toolName ?? '');
            const args = chunk.payload?.args;
            if (toolCallId && !startedToolCalls.has(toolCallId)) {
              startedToolCalls.add(toolCallId);
              sse(res, { type: 'TOOL_CALL_START', toolCallId, toolCallName, input: args });
              sse(res, {
                type: 'TOOL_CALL_ARGS',
                toolCallId,
                delta: JSON.stringify(args ?? {}),
              });
              if (isClientExecutedTool(toolCallName)) {
                sse(res, { type: 'TOOL_CALL_END', toolCallId });
                const pending: PendingClientTool = {
                  toolCallId,
                  name: toolCallName,
                  arguments: args,
                  threadId,
                  agentId: definition.id,
                  runId,
                  sequence: pendingClientTools.length,
                };
                pendingClientTools.push(pending);
                sse(res, { type: 'CUSTOM', name: TELEGRAM_CLIENT_TOOL_EVENT, value: pending });
              }
            }
          } else if (chunk.type === 'tool-result') {
            const toolCallId = String(chunk.payload?.toolCallId ?? '');
            if (!isClientExecutedTool(String(chunk.payload?.toolName ?? ''))) {
              sse(res, {
                type: 'TOOL_CALL_END',
                toolCallId,
                result: chunk.payload?.result,
              });
            }
          } else if (chunk.type === 'error') {
            throw new Error(String((chunk.payload as { error?: unknown } | undefined)?.error ?? 'agent error'));
          }
        }
      } finally {
        await selection.dispose();
      }
    }

    sse(res, { type: 'STATE_DELTA', delta: [{ op: 'add', path: '/lastAnswer', value: answer }] });
    sse(res, {
      type: 'RUN_FINISHED',
      threadId,
      runId,
      ...(pendingClientTools.length > 0 ? { pendingClientTools } : {}),
    });
    res.end();
    logger.info({ threadId, runId, agent: definition.id, pendingClientTools: pendingClientTools.length }, 'run finished');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error({ error: message, agent: definition.id }, 'run failed');
    sse(res, { type: 'RUN_ERROR', message });
    res.end();
  }
};

const handleHitl = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
  const claims = await authenticateRequest(req, authSecret());
  const raw = await readBody(req);
  const parsed = HitlDecisionSchema.safeParse(raw ? JSON.parse(raw) : {});
  if (!parsed.success) {
    json(res, 400, { error: 'invalid decision' });
    return;
  }
  const owner = registry.owner(parsed.data.suspensionId);
  if (!owner) {
    json(res, 404, { error: 'unknown suspension' });
    return;
  }
  assertDecisionOwner(claims, owner.userId);
  const result = registry.complete(parsed.data.suspensionId, parsed.data);
  if (result === 'expired') {
    json(res, 409, { error: 'suspension expired' });
    return;
  }
  if (result === 'unknown') {
    json(res, 404, { error: 'unknown suspension' });
    return;
  }
  json(res, 200, { ok: true, decision: parsed.data.decision });
};

const handleClear = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
  await authenticateRequest(req, authSecret());
  const raw = await readBody(req);
  const input = raw ? (JSON.parse(raw) as { threadId?: string }) : {};
  const threadId = input.threadId;
  if (!threadId) {
    json(res, 400, { error: 'threadId is required' });
    return;
  }
  for (const agent of systemConfig.mastra.agents) {
    if (agent.type === 'mastra-local') await memory.getMemory(agent.id).deleteThread(threadId);
  }
  json(res, 200, { ok: true });
};

const handleAgents = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
  const claims = await authenticateRequest(req, authSecret());
  const decision = claims ? resolveAccess(systemConfig, claims.sub) : null;
  const agents = systemConfig.mastra.agents.filter(
    (agent) => !decision || canUseAgent(systemConfig, decision, agent.id),
  );
  json(res, 200, {
    defaultAgent: systemConfig.mastra.defaultAgent,
    agents: agents.map((agent) => ({
      id: agent.id,
      name: agent.name,
      type: agent.type,
      ...(agent.type === 'mastra-local' ? { model: agent.model } : {}),
    })),
  });
};

const server = createServer((req, res) => {
  const route = (handler: () => Promise<void>): void => {
    void handler().catch((error: unknown) => {
      if (error instanceof AuthError) {
        json(res, error.status, { error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      logger.error({ error: message, url: req.url }, 'request failed');
      if (!res.headersSent) json(res, 500, { error: message });
      else res.end();
    });
  };

  if (req.method === 'POST' && req.url === '/run') return route(() => handleRun(req, res));
  if (req.method === 'POST' && req.url === '/hitl') return route(() => handleHitl(req, res));
  if (req.method === 'POST' && req.url === '/clear') return route(() => handleClear(req, res));
  if (req.method === 'GET' && req.url === '/agents') return route(() => handleAgents(req, res));
  if (req.method === 'GET' && req.url === '/health') {
    json(res, 200, { status: 'ok' });
    return;
  }
  res.writeHead(404).end();
});

if (!startupFailed) {
  server.listen(PORT, () => {
    logger.info({ port: PORT, mcpServers: systemConfig.mastra.mcpServers.length }, 'mastra-server listening');
  });

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');
    registry.clearAll();
    await mcpRuntime.close().catch((error: unknown) => {
      logger.error({ error: error instanceof Error ? error.message : String(error) }, 'MCP shutdown failed');
    });
    server.close();
    server.closeAllConnections();
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}
