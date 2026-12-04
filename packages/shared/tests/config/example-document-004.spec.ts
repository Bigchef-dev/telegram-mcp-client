import { describe, expect, it } from 'vitest';
import { loadSystemConfig } from '../../src/config/loader';

const env = {
  TELEGRAM_BOT_TOKEN: '111111:default-bot',
  TELEGRAM_CALENDAR_BOT_TOKEN: '222222:calendar-bot',
  INTERNAL_JWT_SECRET: 's'.repeat(40),
  CALDAV_URL: 'https://caldav.example',
  CALDAV_USERNAME: 'user',
  CALDAV_PASSWORD: 'pass',
  MCP_DOCS_URL: 'https://docs.example/sse',
  MCP_DOCS_TOKEN: 'docs-token',
  A2A_CODE_AGENT_URL: 'https://code.example',
  A2A_CODE_AGENT_PUBKEY: 'pub-key',
  A2A_RESEAU_PUBKEY: 'pub-key-2',
};

describe('004 example document', () => {
  it('validates and exposes the declared topology', () => {
    const { config, warnings } = loadSystemConfig({
      path: 'specs/004-agent-centric-config/contracts/system-config.example.yaml',
      repoRoot: process.cwd(),
      env,
    });
    expect(config.gateway.botToken).toBe('111111:default-bot');
    expect(config.gateway.auth?.jwtTtlSeconds).toBe(300);
    expect(Object.keys(config.accessControl?.roles ?? {})).toEqual(['admin', 'developer', 'viewer']);
    expect(config.accessControl?.users?.['987654321']?.roles).toEqual(['developer']);
    expect(config.mastra.agents.find((agent) => agent.id === 'code-assistant')?.type).toBe(
      'a2a-remote',
    );
    expect(config.mastra.agents.find((agent) => agent.id === 'calendar')?.type).toBe('mastra-local');
    const caldav = config.mastra.mcpServers.find((server) => server.id === 'caldav-mcp');
    expect(caldav?.requireApprovalTools).toEqual(['delete_event', 'update_event']);
    expect(warnings).toEqual([]);
  });
});
