export type EnvLike = Record<string, string | undefined>;

export interface InterpolationResult {
  value: unknown;
  /** Referenced environment variable names (never values). */
  variables: string[];
  /** Referenced variables that were not set. */
  missing: string[];
}

const PATTERN = /\$\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

/**
 * Resolves `${VAR}` placeholders in string values from the environment.
 * `$${VAR}` is an escaped literal. Values are never echoed back; only names are
 * collected.
 */
export function interpolateEnv(value: unknown, env: EnvLike): InterpolationResult {
  const variables = new Set<string>();
  const missing = new Set<string>();

  const visit = (node: unknown): unknown => {
    if (typeof node === 'string') {
      return node.replace(PATTERN, (match, escaped: string | undefined, name: string | undefined) => {
        if (escaped) return `\${${escaped}}`;
        if (!name) return match;
        const resolved = env[name];
        if (resolved === undefined) {
          missing.add(name);
          return match;
        }
        variables.add(name);
        return resolved;
      });
    }
    if (Array.isArray(node)) return node.map(visit);
    if (node !== null && typeof node === 'object') {
      const out: Record<string, unknown> = {};
      for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
        out[key] = visit(child);
      }
      return out;
    }
    return node;
  };

  return {
    value: visit(value),
    variables: [...variables].sort(),
    missing: [...missing].sort(),
  };
}
