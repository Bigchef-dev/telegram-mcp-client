import { describe, expect, it } from 'vitest';
import { SystemConfigSchema } from '../../src/config/schema';
import { agent, validConfig } from './fixtures';

const stdioServer = {
  id: 'docker-mcp',
  transport: 'stdio',
  command: 'docker',
  args: ['run', '-i', '--rm', 'mcp/docker'],
  env: { DOCKER_HOST: '${DOCKER_HOST}' },
};

const httpServer = {
  id: 'docs-mcp',
  transport: 'http-sse',
  url: 'http://docs-mcp:7001/sse',
  headers: { Authorization: 'Bearer ${DOCS_MCP_TOKEN}' },
};

describe('MCP server catalog', () => {
  it('accepts stdio and http-sse servers with defaults', () => {
    const doc = validConfig();
    (doc.mastra as Record<string, unknown>).mcpServers = [
      { id: 'minimal', transport: 'stdio', command: 'node' },
      httpServer,
    ];
    const result = SystemConfigSchema.safeParse(doc);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.mastra.mcpServers[0]).toMatchObject({ args: [], env: {} });
      expect(result.data.mastra.mcpServers[1]).toMatchObject({ headers: httpServer.headers });
    }
  });

  it('rejects a command that embeds arguments', () => {
    const doc = validConfig();
    (doc.mastra as Record<string, unknown>).mcpServers = [
      { id: 'caldav', transport: 'stdio', command: 'npx -y @ni-c/caldav-mcp@1.4.0' },
    ];
    const result = SystemConfigSchema.safeParse(doc);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => /put arguments in args/.test(i.message))).toBe(true);
    }
  });

  it('rejects an unknown transport', () => {
    const doc = validConfig();
    (doc.mastra as Record<string, unknown>).mcpServers = [
      { id: 'bad', transport: 'websocket', url: 'ws://x' },
    ];
    expect(SystemConfigSchema.safeParse(doc).success).toBe(false);
  });

  it('rejects agent references to servers missing from the catalog', () => {
    const doc = validConfig();
    (doc.mastra as Record<string, unknown>).agents = [agent({ mcpServers: ['ghost'] })];
    const result = SystemConfigSchema.safeParse(doc);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => /unknown MCP server "ghost"/.test(i.message))).toBe(
        true,
      );
    }
  });

  it('accepts agent references that exist in the catalog', () => {
    const doc = validConfig();
    (doc.mastra as Record<string, unknown>).mcpServers = [stdioServer];
    (doc.mastra as Record<string, unknown>).agents = [agent({ mcpServers: ['docker-mcp'] })];
    expect(SystemConfigSchema.safeParse(doc).success).toBe(true);
  });

  it('rejects duplicate MCP server ids', () => {
    const doc = validConfig();
    (doc.mastra as Record<string, unknown>).mcpServers = [stdioServer, { ...stdioServer }];
    const result = SystemConfigSchema.safeParse(doc);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => /duplicate MCP server id/.test(i.message))).toBe(true);
    }
  });
});
