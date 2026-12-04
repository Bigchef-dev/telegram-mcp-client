import { describe, expect, it } from 'vitest';
import { SystemConfigError } from '../../src/config/errors';
import { loadSystemConfig } from '../../src/config/loader';
import { writeTempConfig } from './fixtures';

const document = (headers: string): string => `version: 1
mastra:
  defaultAgent: assistant
  mcpServers:
    - id: docs
      transport: http-sse
      url: http://docs-mcp:7001/sse
      headers:
${headers}
  agents:
    - id: assistant
      name: Assistant
      model: mistral/mistral-small-latest
      mcpServers: ["docs"]
`;

describe('MCP secret references', () => {
  it('resolves ${VAR} references in headers', () => {
    const { dir, path } = writeTempConfig(document('        Authorization: "Bearer ${DOCS_TOKEN}"'));
    const result = loadSystemConfig({ path, repoRoot: dir, env: { DOCS_TOKEN: 'abc123' } });
    expect(result.config.mastra.mcpServers[0]).toMatchObject({
      transport: 'http-sse',
      headers: { Authorization: 'Bearer abc123' },
    });
  });

  it('rejects literal secret-like headers', () => {
    const { dir, path } = writeTempConfig(document('        Authorization: "Bearer abc123"'));
    expect(() => loadSystemConfig({ path, repoRoot: dir, env: {} })).toThrow(SystemConfigError);
  });

  it('allows non-sensitive literal headers', () => {
    const { dir, path } = writeTempConfig(document('        X-Api-Version: "2025-03-26"'));
    const result = loadSystemConfig({ path, repoRoot: dir, env: {} });
    expect(result.config.mastra.mcpServers[0]).toMatchObject({
      headers: { 'X-Api-Version': '2025-03-26' },
    });
  });
});
