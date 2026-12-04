import { createHash } from 'node:crypto';
import { MCPClient, type MastraMCPServerDefinition } from '@mastra/mcp';
import type { McpServerDefinition, SystemConfig } from '@shared/config';

export type McpToolMap = Record<string, unknown>;

/** Maps a declarative MCP server entry to a `@mastra/mcp` server definition. */
export const toMastraServerDefinition = (
  server: McpServerDefinition,
  extraHeaders: Record<string, string> = {},
): MastraMCPServerDefinition => {
  if (server.transport === 'stdio') {
    return {
      command: server.command,
      args: server.args,
      env: server.env,
      ...(server.cwd ? { cwd: server.cwd } : {}),
    } as MastraMCPServerDefinition;
  }

  const headers = { ...server.headers, ...extraHeaders };
  const hasHeaders = Object.keys(headers).length > 0;
  return {
    url: new URL(server.url),
    requestInit: { headers },
    ...(hasHeaders
      ? {
          eventSourceInit: {
            fetch: (input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
              const merged = new Headers(init?.headers);
              for (const [key, value] of Object.entries(headers)) merged.set(key, value);
              return fetch(input, { ...init, headers: merged });
            },
          },
        }
      : {}),
  } as MastraMCPServerDefinition;
};

/** Builds the `@mastra/mcp` server map from the declarative catalog. */
export const buildServerMap = (
  config: SystemConfig,
  extraHeaders: Record<string, string> = {},
): Record<string, MastraMCPServerDefinition> =>
  Object.fromEntries(
    config.mastra.mcpServers.map((server) => [server.id, toMastraServerDefinition(server, extraHeaders)]),
  );

/** Keeps only the tools belonging to the servers an agent may use. */
export const selectToolsForAgent = (
  toolsByServer: Readonly<Record<string, McpToolMap>>,
  serverIds: readonly string[],
): McpToolMap => {
  const selected: McpToolMap = {};
  for (const serverId of serverIds) {
    Object.assign(selected, toolsByServer[serverId] ?? {});
  }
  return selected;
};

/** Bare tool name (without the `${serverId}_` namespace) for approval matching. */
export const bareToolName = (serverId: string, toolName: string): string =>
  toolName.startsWith(`${serverId}_`) ? toolName.slice(serverId.length + 1) : toolName;

export interface AgentMcpSelection {
  tools: McpToolMap;
  dispose(): Promise<void>;
}

export interface AgentMcpOptions {
  token?: string;
  traceId?: string;
}

export interface McpRuntime {
  /** Startup connections for servers that do not forward the user identity. */
  staticTools: Readonly<Record<string, McpToolMap>>;
  /** Servers whose tools are built per run with the caller's token. */
  forwardingServers: ReadonlySet<string>;
  /** Declared servers that could not be reached at startup. */
  unavailable: readonly string[];
  forAgent(serverIds: readonly string[], options?: AgentMcpOptions): Promise<AgentMcpSelection>;
  close(): Promise<void>;
}

interface CachedClient {
  client: MCPClient;
  tools: McpToolMap;
  expiresAt: number;
}

const FORWARD_CACHE_TTL_MS = 60_000;
const FORWARD_CACHE_MAX = 20;

const tokenKey = (serverId: string, token: string): string =>
  `${serverId}:${createHash('sha256').update(token).digest('hex').slice(0, 12)}`;

/**
 * Connects every declared server independently so one outage never blocks
 * startup (FR-034). Servers with `forwardUserJwt` are connected per run.
 */
export async function createMcpRuntime(config: SystemConfig): Promise<McpRuntime> {
  const staticTools: Record<string, McpToolMap> = {};
  const forwardingServers = new Set<string>();
  const unavailable: string[] = [];
  const staticClients: MCPClient[] = [];
  const forwardingCache = new Map<string, CachedClient>();

  const connect = async (
    server: McpServerDefinition,
    extraHeaders: Record<string, string>,
  ): Promise<{ client: MCPClient; tools: McpToolMap }> => {
    const client = new MCPClient({ servers: { [server.id]: toMastraServerDefinition(server, extraHeaders) } });
    try {
      const tools = (await client.getTools()) as McpToolMap;
      return { client, tools };
    } catch (error) {
      await client.disconnect().catch(() => undefined);
      throw error;
    }
  };

  const results = await Promise.allSettled(
    config.mastra.mcpServers
      .filter((server) => !server.forwardUserJwt)
      .map(async (server) => ({ server, ...(await connect(server, {})) })),
  );

  for (const [index, result] of results.entries()) {
    const declared = config.mastra.mcpServers.filter((server) => !server.forwardUserJwt)[index];
    if (!declared) continue;
    if (result.status === 'fulfilled') {
      staticTools[declared.id] = result.value.tools;
      staticClients.push(result.value.client);
    } else {
      unavailable.push(declared.id);
    }
  }
  for (const server of config.mastra.mcpServers) {
    if (server.forwardUserJwt) forwardingServers.add(server.id);
  }

  const runtime: McpRuntime = {
    staticTools,
    forwardingServers,
    unavailable,
    async forAgent(serverIds, options = {}) {
      const tools: McpToolMap = {};
      const disposable: MCPClient[] = [];

      for (const serverId of serverIds) {
        const server = config.mastra.mcpServers.find((candidate) => candidate.id === serverId);
        if (!server) continue;
        if (!forwardingServers.has(serverId)) continue; // merged below

        const headers: Record<string, string> = {};
        if (options.token) headers.Authorization = `Bearer ${options.token}`;
        if (options.traceId) headers['X-Trace-Id'] = options.traceId;

        const cacheKey = tokenKey(serverId, options.token ?? 'anonymous');
        const cached = forwardingCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
          Object.assign(tools, cached.tools);
          continue;
        }
        try {
          const { client, tools: serverTools } = await connect(server, headers);
          forwardingCache.set(cacheKey, {
            client,
            tools: serverTools,
            expiresAt: Date.now() + FORWARD_CACHE_TTL_MS,
          });
          if (forwardingCache.size > FORWARD_CACHE_MAX) {
            const oldest = forwardingCache.keys().next().value;
            if (oldest !== undefined) {
              const evicted = forwardingCache.get(oldest);
              forwardingCache.delete(oldest);
              await evicted?.client.disconnect().catch(() => undefined);
            }
          }
          Object.assign(tools, serverTools);
        } catch {
          if (!unavailable.includes(serverId)) unavailable.push(serverId);
        }
      }

      Object.assign(tools, selectToolsForAgent(staticTools, serverIds));
      return {
        tools,
        dispose: async () => {
          for (const client of disposable) await client.disconnect().catch(() => undefined);
        },
      };
    },
    async close() {
      for (const client of staticClients) await client.disconnect().catch(() => undefined);
      for (const cached of forwardingCache.values()) {
        await cached.client.disconnect().catch(() => undefined);
      }
      forwardingCache.clear();
    },
  };

  return runtime;
}

export const closeMcpRuntime = async (runtime: McpRuntime): Promise<void> => runtime.close();
