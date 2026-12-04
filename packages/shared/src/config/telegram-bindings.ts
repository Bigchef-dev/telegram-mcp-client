import { SystemConfigError, type ConfigSource, type ValidationIssue } from './errors';
import type { SystemConfig } from './schema';

const ENV_REFERENCE = /^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * A bot token identifies a real bot, so the document may only reference it from
 * the environment. Runs before interpolation, while `${VAR}` is still visible.
 */
export function assertTelegramBotTokenReferences(raw: unknown, source: ConfigSource): void {
  if (!isRecord(raw) || !isRecord(raw.mastra) || !Array.isArray(raw.mastra.agents)) return;

  const issues: ValidationIssue[] = [];
  raw.mastra.agents.forEach((agent, index) => {
    if (!isRecord(agent) || !isRecord(agent.telegram)) return;
    const token = agent.telegram.botToken;
    if (typeof token !== 'string') return;
    if (ENV_REFERENCE.test(token)) return;
    const id = typeof agent.id === 'string' ? agent.id : String(index);
    issues.push({
      path: `mastra.agents.${id}.telegram.botToken`,
      message: 'bot token must reference an environment variable (${VAR})',
    });
  });

  if (issues.length > 0) {
    throw new SystemConfigError(
      'Telegram bot tokens must reference environment variables',
      issues,
      source,
    );
  }
}

/** Agents bound to a Telegram bot, in declaration order. */
export interface AgentBotBinding {
  agentId: string;
  agentName: string;
  botToken: string;
}

export function listAgentBots(config: SystemConfig): AgentBotBinding[] {
  return config.mastra.agents.flatMap((agent) =>
    agent.telegram
      ? [{ agentId: agent.id, agentName: agent.name, botToken: agent.telegram.botToken }]
      : [],
  );
}
