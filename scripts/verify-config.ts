import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  SystemConfigError,
  formatConfigError,
  loadSystemConfig,
  type SystemConfig,
} from '@shared/config';

const ROOT = process.cwd();

/** Dummy environment: CI only proves the documents validate, never real secrets. */
const ENV: Record<string, string> = {
  TELEGRAM_BOT_TOKEN: '111111:ci-default-bot',
  TELEGRAM_CALENDAR_BOT_TOKEN: '222222:ci-calendar-bot',
  CALENDAR_BOT_TOKEN: '222222:ci-calendar-bot',
  INTERNAL_JWT_SECRET: 'c'.repeat(48),
  CALDAV_URL: 'https://caldav.invalid',
  CALDAV_USERNAME: 'ci',
  CALDAV_PASSWORD: 'ci',
  DOCKER_HOST: 'unix:///var/run/docker.sock',
  DOCS_MCP_TOKEN: 'ci',
  LOGS_MCP_URL: 'http://logs.invalid/sse',
  MCP_DOCS_URL: 'http://docs.invalid/sse',
  MCP_DOCS_TOKEN: 'ci',
  OCR_ENDPOINT: 'http://ocr.invalid/tesseract',
  A2A_CODE_AGENT_URL: 'https://code.invalid',
  A2A_CODE_AGENT_PUBKEY: 'ci-public-key',
  A2A_RESEAU_PUBKEY: 'ci-public-key',
};

const DOCUMENTS = [
  'config/system.yaml',
  'config/system.docker.yaml',
  'specs/003-declarative-system-config/contracts/system-config.example.yaml',
  'specs/004-agent-centric-config/contracts/system-config.example.yaml',
];

let failures = 0;

const describeConfig = (config: SystemConfig): string => {
  const agents = config.mastra.agents.reduce<Record<string, number>>((counts, agent) => {
    counts[agent.type] = (counts[agent.type] ?? 0) + 1;
    return counts;
  }, {});
  return [
    `${config.mastra.agents.length} agent(s)`,
    Object.entries(agents)
      .map(([type, count]) => `${count} ${type}`)
      .join(', '),
    `${config.mastra.mcpServers.length} integration(s)`,
    `${Object.keys(config.accessControl?.roles ?? {}).length} role(s)`,
  ].join(' | ');
};

for (const document of DOCUMENTS) {
  try {
    const { config, warnings } = loadSystemConfig({ path: document, repoRoot: ROOT, env: ENV });
    console.log(`✅ ${document}: ${describeConfig(config)}`);
    warnings.forEach((warning) => console.log(`   ⚠️  ${warning}`));
  } catch (error) {
    failures += 1;
    console.error(`❌ ${document}`);
    console.error(error instanceof SystemConfigError ? formatConfigError(error) : error);
  }
}

/** Negative checks: the gate must actually fail on a broken or leaky document. */
const expectFailure = (name: string, content: string): void => {
  const dir = mkdtempSync(join(tmpdir(), 'config-check-'));
  const path = join(dir, 'system.yaml');
  writeFileSync(path, content, 'utf8');
  try {
    loadSystemConfig({ path, repoRoot: dir, env: ENV });
    failures += 1;
    console.error(`❌ negative check "${name}" was accepted but should have been rejected`);
  } catch {
    console.log(`✅ negative check "${name}" rejected as expected`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const base = [
  'version: 1',
  'mastra:',
  '  defaultAgent: a',
  '  agents:',
  '    - id: a',
  '      name: A',
  '      model: mistral/mistral-small-latest',
  '',
].join('\n');

expectFailure('unknown key', `${base}unknownSection: true\n`);
expectFailure(
  'literal bot token',
  base.replace('version: 1', 'version: 1\ngateway:\n  botToken: "123456:literal-secret"'),
);
expectFailure(
  'unknown delegation target',
  `${base}      subAgents: ["ghost"]\n`,
);

if (failures > 0) {
  console.error(`\n${failures} configuration check(s) failed.`);
  process.exitCode = 1;
} else {
  console.log('\nAll configuration checks passed.');
}
