import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SystemConfig } from '@shared/config';

const { constructorMock, getToolsMock, disconnectMock } = vi.hoisted(() => ({
  constructorMock: vi.fn(),
  getToolsMock: vi.fn(),
  disconnectMock: vi.fn(),
}));

vi.mock('@mastra/mcp', () => ({
  MCPClient: class {
    constructor(options: unknown) {
      constructorMock(options);
    }
    getTools(): Promise<Record<string, unknown>> {
      return getToolsMock();
    }
    async disconnect(): Promise<void> {
      await disconnectMock();
    }
  },
}));

import {
  buildServerMap,
  closeMcpRuntime,
  createMcpRuntime,
  selectToolsForAgent,
  toMastraServerDefinition,
} from '../../src/mcp/client';

const config = (mcpServers: SystemConfig['mastra']['mcpServers']): SystemConfig =>
  ({
    version: 1,
    gateway: {
      debounceMs: 400,
      maxHistoryMessages: 20,
      timezone: 'Europe/Paris',
      ocr: { enabled: false, languages: ['eng', 'fra'] },
    },
    mastra: {
      defaultAgent: 'assistant',
      mcpServers,
      agents: [
        {
          id: 'assistant',
          name: 'Assistant',
          model: 'mistral/mistral-small-latest',
          allowedRoles: [],
          mcpServers: [],
          a2aPeers: [],
        },
      ],
    },
  }) as SystemConfig;

afterEach(() => {
  vi.clearAllMocks();
});

describe('MCP client', () => {
  it('maps a stdio server definition', () => {
    expect(
      toMastraServerDefinition({
        id: 'docker',
        transport: 'stdio',
        command: 'docker',
        args: ['run', '-i', 'mcp/docker'],
        env: { DOCKER_HOST: 'unix:///var/run/docker.sock' },
      }),
    ).toMatchObject({
      command: 'docker',
      args: ['run', '-i', 'mcp/docker'],
      env: { DOCKER_HOST: 'unix:///var/run/docker.sock' },
    });
  });

  it('maps an http-sse server and injects headers in the SSE fallback', async () => {
    const definition = toMastraServerDefinition({
      id: 'docs',
      transport: 'http-sse',
      url: 'http://docs/sse',
      headers: { Authorization: 'Bearer token' },
    });
    expect(definition).toMatchObject({
      url: new URL('http://docs/sse'),
      requestInit: { headers: { Authorization: 'Bearer token' } },
    });

    const fetchMock = vi.fn<typeof fetch>(async () => new Response('ok'));
    vi.stubGlobal('fetch', fetchMock);
    const eventSourceInit = (
      definition as unknown as { eventSourceInit: { fetch: typeof fetch } }
    ).eventSourceInit;
    await eventSourceInit.fetch('http://docs/sse', { headers: { Accept: 'text/event-stream' } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const headers = new Headers(fetchMock.mock.calls[0]![1]!.headers);
    expect(headers.get('accept')).toBe('text/event-stream');
    expect(headers.get('authorization')).toBe('Bearer token');
    vi.unstubAllGlobals();
  });

  it('builds the server map from the catalog', () => {
    const map = buildServerMap(
      config([
        { id: 'a', transport: 'stdio', command: 'node', args: [], env: {} },
        { id: 'b', transport: 'http-sse', url: 'http://b/sse', headers: {} },
      ]),
    );
    expect(Object.keys(map)).toEqual(['a', 'b']);
  });

  it('selects tools belonging to the agent servers only', () => {
    const tools = { docs_search: {}, docs_read: {}, other_call: {} };
    expect(Object.keys(selectToolsForAgent(tools, ['docs']))).toEqual(['docs_search', 'docs_read']);
    expect(selectToolsForAgent(tools, [])).toEqual({});
  });

  it('returns an empty runtime without a catalog', async () => {
    const runtime = await createMcpRuntime(config([]));
    expect(runtime).toEqual({ client: null, tools: {} });
    expect(constructorMock).not.toHaveBeenCalled();
  });

  it('connects to declared servers and exposes their tools', async () => {
    getToolsMock.mockResolvedValue({ docs_search: {} });
    const runtime = await createMcpRuntime(
      config([{ id: 'docs', transport: 'http-sse', url: 'http://docs/sse', headers: {} }]),
    );
    expect(runtime.tools).toEqual({ docs_search: {} });
    expect(constructorMock).toHaveBeenCalledWith({
      servers: { docs: expect.objectContaining({ url: new URL('http://docs/sse') }) },
    });
    await closeMcpRuntime(runtime);
    expect(disconnectMock).toHaveBeenCalledTimes(1);
  });

  it('disconnects when tool discovery fails', async () => {
    getToolsMock.mockRejectedValue(new Error('connection refused'));
    await expect(
      createMcpRuntime(config([{ id: 'docs', transport: 'http-sse', url: 'http://docs/sse', headers: {} }])),
    ).rejects.toThrow('connection refused');
    expect(disconnectMock).toHaveBeenCalledTimes(1);
  });
});
