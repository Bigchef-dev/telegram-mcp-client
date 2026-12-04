import { MCPClient, type MastraMCPServerDefinition } from '@mastra/mcp';
import type { McpServerDefinition, SystemConfig } from '@shared/config';

export type McpToolMap = Record<string, unknown>;

export interface McpRuntime {
  client: MCPClient | null;
  tools: McpToolMap;
}

/** Maps a declarative MCP server entry to a `@mastra/mcp` server definition. */
export const toMastraServerDefinition = (
  server: McpServerDefinition,
): MastraMCPServerDefinition => {
  if (server.transport === 'stdio') {
    return {
      command: server.command,
      args: server.args,
      env: server.env,
      ...(server.cwd ? { cwd: server.cwd } : {}),
    } as MastraMCPServerDefinition;
  }

  const headers = server.headers;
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
): Record<string, MastraMCPServerDefinition> =>
  Object.fromEntries(
    config.mastra.mcpServers.map((server) => [server.id, toMastraServerDefinition(server)]),
  );

/** Keeps only the tools belonging to the servers an agent declared. */
export const selectToolsForAgent = (
  tools: McpToolMap,
  serverIds: readonly string[],
): McpToolMap => {
  if (serverIds.length === 0) return {};
  const prefixes = serverIds.map((id) => `${id}_`);
  return Object.fromEntries(
    Object.entries(tools).filter(([name]) => prefixes.some((prefix) => name.startsWith(prefix))),
  );
};

/**
 * Connects to every declared MCP server and resolves the available tools.
 * Returns an empty runtime when the catalog is empty.
 */
export const createMcpRuntime = async (config: SystemConfig): Promise<McpRuntime> => {
  const servers = buildServerMap(config);
  if (Object.keys(servers).length === 0) return { client: null, tools: {} };

  const client = new MCPClient({ servers });
  try {
    const tools = (await client.getTools()) as McpToolMap;
    return { client, tools };
  } catch (error) {
    await client.disconnect().catch(() => undefined);
    throw error;
  }
};

export const closeMcpRuntime = async (runtime: McpRuntime): Promise<void> => {
  if (runtime.client) await runtime.client.disconnect();
};
