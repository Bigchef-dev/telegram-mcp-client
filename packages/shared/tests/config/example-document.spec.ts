import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { loadSystemConfig } from '../../src/config/loader';

const examplePath = resolve(
  process.cwd(),
  'specs/003-declarative-system-config/contracts/system-config.example.yaml',
);

describe('canonical example document', () => {
  it('validates and loads', () => {
    const result = loadSystemConfig({
      path: examplePath,
      repoRoot: process.cwd(),
      env: {
        OCR_ENDPOINT: 'http://ocr-service:8080/ocr',
        DOCS_MCP_TOKEN: 'docs-token',
        TELEGRAM_BOT_TOKEN: '123456:ABCDEF',
        LOGS_MCP_URL: 'http://logs-mcp:7002/sse',
        DOCKER_HOST: 'unix:///var/run/docker.sock',
      },
    });
    expect(result.config.version).toBe(1);
    expect(result.config.mastra.agents.map((a) => a.id)).toContain('agent-ops');
    expect(result.config.gateway.ocr.endpoint).toBe('http://ocr-service:8080/ocr');
    expect(result.config.mastra.mcpServers.map((server) => server.transport)).toEqual([
      'http-sse',
      'http-sse',
      'stdio',
      'stdio',
    ]);
    expect(result.config.mastra.mcpServers[0]).toMatchObject({
      headers: { Authorization: 'Bearer docs-token' },
    });
    expect(result.config.mastra.agents[0]?.telegram).toEqual({ botToken: '123456:ABCDEF' });
  });
});
