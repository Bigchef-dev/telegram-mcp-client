import { SystemConfigError, type ConfigSource, type ValidationIssue } from './errors';
import { SECRET_PATTERNS } from './schema';

const ENV_REFERENCE = /\$\{[A-Za-z_][A-Za-z0-9_]*\}/;
const SENSITIVE_KEY = /(authorization|token|secret|password|passwd|api[-_]?key|credential|cookie)/i;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Sensitive MCP `env`/`headers` entries must come from the environment so that
 * secrets never live in the YAML document. Runs before interpolation, while the
 * `${VAR}` reference is still visible.
 */
export function assertMcpSecretReferences(raw: unknown, source: ConfigSource): void {
  if (!isRecord(raw) || !isRecord(raw.mastra) || !Array.isArray(raw.mastra.mcpServers)) return;

  const issues: ValidationIssue[] = [];
  raw.mastra.mcpServers.forEach((server, index) => {
    if (!isRecord(server)) return;
    const id = typeof server.id === 'string' ? server.id : String(index);
    for (const bucketName of ['env', 'headers'] as const) {
      const bucket = server[bucketName];
      if (!isRecord(bucket)) continue;
      for (const [key, value] of Object.entries(bucket)) {
        const path = `mastra.mcpServers.${id}.${bucketName}.${key}`;
        if (typeof value !== 'string') continue;
        const looksLikeSecret = SECRET_PATTERNS.some((pattern) => pattern.test(value));
        if (SENSITIVE_KEY.test(key) && !ENV_REFERENCE.test(value)) {
          issues.push({
            path,
            message: 'secret-like value must reference an environment variable (${VAR})',
          });
          continue;
        }
        if (looksLikeSecret && !ENV_REFERENCE.test(value)) {
          issues.push({
            path,
            message: 'value looks like a secret; reference it through ${VAR} from the environment',
          });
        }
      }
    }
  });

  if (issues.length > 0) {
    throw new SystemConfigError(
      'MCP server secrets must reference environment variables',
      issues,
      source,
    );
  }
}
