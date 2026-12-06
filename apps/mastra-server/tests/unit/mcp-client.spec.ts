import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SystemConfig } from '@shared/config';

const { constructorMock, disconnectMock } = vi.hoisted(() => ({
  constructorMock: vi.fn(),
  disconnectMock: vi.fn(),
}));

vi.mock('@mastra/mcp', () => ({
  MCPClient: class {
    private readonly id: string;
    constructor(options: { servers: Record<string, unknown> }) {
      this.id = Object.keys(options.servers)[0] ?? 'unknown';
      constructorMock(options);
    }
    async getTools(): Promise<Record<string, unknown>> {
      if (this.id === 'bad') throw new Error('connection refused');
      return { [`${this.id}_search`]: { description: 'search' } };
    }
    async disconnect(): Promise<void> {
      disconnectMock();
    }
  },
}));

import {
  bareToolName,
  buildServerMap,
  closeMcpRuntime,
  createMcpRuntime,
  selectToolsForAgent,
  toMastraServerDefinition,
} from '../../src/mcp/client';

const stdio = (id: string, extra: Partial<{ forwardUserJwt: boolean }> = {}) => ({
  id,
  transport: 'stdio' as const,
  command: 'node',
  args: [],
  env: {},
  forwardUserJwt: false,
  requireApprovalTools: [],
  ...extra,
});

const http = (id: string, extra: Partial<{ forwardUserJwt: boolean }> = {}) => ({
  id,
  transport: 'http-sse' as const,
  url: `http://${id}/sse`,
  headers: {},
  forwardUserJwt: false,
  requireApprovalTools: [],
  ...extra,
});

const config = (mcpServers: SystemConfig['mastra']['mcpServers']): SystemConfig =>
  ({
    version: 1,
    gateway: {
      debounceMs: 400,
      maxHistoryMessages: 20,
      timezone: 'Europe/Paris',
      hitlTtlSeconds: 3600,
      ocr: { enabled: false, languages: ['eng', 'fra'] },
      language: { defaultLocale: 'en' },
    },
    mastra: {
      defaultAgent: 'assistant',
      mcpServers,
      agents: [
        {
          id: 'assistant',
          type: 'mastra-local',
          name: 'Assistant',
          model: 'mistral/mistral-small-latest',
          allowedRoles: [],
          mcpServers: [],
          a2aPeers: [],
          subAgents: [],
          hitlTools: [],
        },
      ],
    },
  }) as SystemConfig;

afterEach(() => {
  vi.clearAllMocks();
});

describe('MCP client', () => {
  it('maps a stdio server definition', () => {
    expect(toMastraServerDefinition(stdio('docker'))).toMatchObject({
      command: 'node',
      args: [],
      env: {},
    });
  });

  it('injects headers in the SSE fallback and adds per-run headers', async () => {
    const definition = toMastraServerDefinition(http('docs'), {
      Authorization: 'Bearer token',
      'X-Trace-Id': 'trace-1',
    });
    const eventSourceInit = (
      definition as unknown as { eventSourceInit: { fetch: typeof fetch } }
    ).eventSourceInit;
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('ok'));
    vi.stubGlobal('fetch', fetchMock);
    await eventSourceInit.fetch('http://docs/sse', { headers: { accept: 'text/event-stream' } });
    const headers = new Headers(fetchMock.mock.calls[0]![1]!.headers);
    expect(headers.get('accept')).toBe('text/event-stream');
    expect(headers.get('authorization')).toBe('Bearer token');
    expect(headers.get('x-trace-id')).toBe('trace-1');
    vi.unstubAllGlobals();
  });

  it('builds the server map from the catalog', () => {
    const map = buildServerMap(config([stdio('a'), http('b')]));
    expect(Object.keys(map)).toEqual(['a', 'b']);
  });

  it('selects tools belonging to the agent servers only', () => {
    const byServer = { docs: { docs_search: {}, docs_read: {} }, other: { other_call: {} } };
    expect(Object.keys(selectToolsForAgent(byServer, ['docs']))).toEqual(['docs_search', 'docs_read']);
    expect(selectToolsForAgent(byServer, [])).toEqual({});
  });

  it('computes the bare tool name for approval matching', () => {
    expect(bareToolName('caldav-mcp', 'caldav-mcp_delete_event')).toBe('delete_event');
    expect(bareToolName('docs', 'other')).toBe('other');
  });

  it('returns an empty runtime without a catalog', async () => {
    const runtime = await createMcpRuntime(config([]));
    expect(runtime.staticTools).toEqual({});
    expect(runtime.forwardingServers.size).toBe(0);
    expect(runtime.unavailable).toEqual([]);
    expect(constructorMock).not.toHaveBeenCalled();
  });

  it('keeps healthy servers when one is unavailable', async () => {
    const runtime = await createMcpRuntime(config([stdio('docs'), stdio('bad')]));
    expect(Object.keys(runtime.staticTools)).toEqual(['docs']);
    expect(runtime.unavailable).toEqual(['bad']);
    await closeMcpRuntime(runtime);
  });

  it('builds a per-run client with the caller token for forwarding servers', async () => {
    const runtime = await createMcpRuntime(config([http('docs', { forwardUserJwt: true })]));
    expect(constructorMock).not.toHaveBeenCalled();
    const selection = await runtime.forAgent(['docs'], { token: 'user-token', traceId: 't1' });
    expect(Object.keys(selection.tools)).toEqual(['docs_search']);
    expect(constructorMock).toHaveBeenCalledWith({
      servers: {
        docs: expect.objectContaining({
          requestInit: { headers: expect.objectContaining({ Authorization: 'Bearer user-token' }) },
        }),
      },
    });
    await closeMcpRuntime(runtime);
    expect(disconnectMock).toHaveBeenCalled();
  });
});
