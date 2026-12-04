import { SystemConfigError, type ConfigSource, type ValidationIssue } from './errors';
import { ENV_REFERENCE_PATTERN } from './schema';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const isReference = (value: unknown): boolean =>
  typeof value === 'string' && ENV_REFERENCE_PATTERN.test(value);

/**
 * Secret-like slots may only reference the environment. Runs before interpolation,
 * while the `${VAR}` expression is still visible (FR-006/FR-009).
 */
export function assertSecretReferences(raw: unknown, source: ConfigSource): void {
  if (!isRecord(raw)) return;
  const issues: ValidationIssue[] = [];

  const check = (path: string, value: unknown): void => {
    if (value === undefined || value === null) return;
    if (isReference(value)) return;
    issues.push({
      path,
      message: 'must reference an environment variable (${VAR})',
    });
  };

  if (isRecord(raw.gateway)) {
    check('gateway.botToken', raw.gateway.botToken);
    if (isRecord(raw.gateway.auth)) {
      check('gateway.auth.jwtSecret', raw.gateway.auth.jwtSecret);
    }
  }

  if (isRecord(raw.mastra) && Array.isArray(raw.mastra.agents)) {
    raw.mastra.agents.forEach((agent, index) => {
      if (!isRecord(agent) || !isRecord(agent.telegram)) return;
      const id = typeof agent.id === 'string' ? agent.id : String(index);
      check(`mastra.agents.${id}.telegram.botToken`, agent.telegram.botToken);
    });
  }

  if (issues.length > 0) {
    throw new SystemConfigError(
      'Secrets must reference environment variables',
      issues,
      source,
    );
  }
}
