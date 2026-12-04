export const REDACTED = '[REDACTED]';

const EXACT_SECRET_KEYS = new Set([
  'authorization',
  'apikey',
  'secret',
  'password',
  'cookie',
  'credential',
  'credentials',
]);

const VALUE_PATTERNS: RegExp[] = [
  /^Bearer\s+.+/i,
  /^sk-[A-Za-z0-9]{16,}/,
  /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/,
];

const normalizeKey = (key: string): string => key.toLowerCase().replace(/[^a-z0-9]/g, '');

export const isSecretKey = (key: string): boolean => {
  const n = normalizeKey(key);
  return (
    EXACT_SECRET_KEYS.has(n) ||
    n.endsWith('token') ||
    n.endsWith('secret') ||
    n.endsWith('password') ||
    n.endsWith('apikey')
  );
};

export const isSecretValue = (value: string): boolean =>
  VALUE_PATTERNS.some((re) => re.test(value));

export interface MaskResult {
  value: unknown;
  /** Dotted paths of redacted fields (never the secret values themselves). */
  fields: string[];
}

/** Deep-copies `input`, redacting secret keys and secret-looking values. */
export function maskSecrets(input: unknown): MaskResult {
  const fields: string[] = [];

  const walk = (value: unknown, path: string): unknown => {
    if (Array.isArray(value)) {
      return value.map((item, index) => walk(item, `${path}[${index}]`));
    }
    if (value !== null && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        const childPath = path ? `${path}.${key}` : key;
        if (isSecretKey(key)) {
          out[key] = REDACTED;
          fields.push(childPath);
        } else {
          out[key] = walk(child, childPath);
        }
      }
      return out;
    }
    if (typeof value === 'string' && isSecretValue(value)) {
      fields.push(path);
      return REDACTED;
    }
    return value;
  };

  return { value: walk(input, ''), fields };
}
