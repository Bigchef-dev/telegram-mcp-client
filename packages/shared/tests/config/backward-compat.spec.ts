import { describe, expect, it } from 'vitest';
import { loadSystemConfig } from '../../src/config/loader';

const env = {
  TELEGRAM_BOT_TOKEN: '123456:abcdef',
  CALENDAR_BOT_TOKEN: '654321:calendar',
  CALDAV_URL: 'https://caldav.example',
  CALDAV_USERNAME: 'user',
  CALDAV_PASSWORD: 'pass',
  DOCKER_HOST: 'unix:///var/run/docker.sock',
  DOCS_MCP_TOKEN: 'token',
  INTERNAL_JWT_SECRET: 'test-secret',
  LOGS_MCP_URL: 'http://logs/sse',
  OCR_ENDPOINT: 'http://localhost:8884/tesseract',
};

describe('backward compatibility', () => {
  it('loads the feature-003 document unchanged and warns about unsigned peers', () => {
    const { config, warnings } = loadSystemConfig({
      path: 'config/system.yaml',
      repoRoot: process.cwd(),
      env,
    });
    expect(config.version).toBe(1);
    expect(config.mastra.defaultAgent).toBe('calendar');
    expect(config.mastra.agents.every((agent) => agent.type === 'mastra-local')).toBe(true);
    expect(config.gateway.hitlTtlSeconds).toBe(3600);
    expect(config.accessControl).toBeUndefined();
    expect(warnings.join(' ')).toContain('agent-reseau');
  });

  it('loads the feature-003 contract example', () => {
    const { config } = loadSystemConfig({
      path: 'specs/003-declarative-system-config/contracts/system-config.example.yaml',
      repoRoot: process.cwd(),
      env,
    });
    expect(config.mastra.agents.map((agent) => agent.id)).toEqual(['assistant-general', 'agent-ops']);
  });
});
