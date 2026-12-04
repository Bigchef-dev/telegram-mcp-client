import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { parse } from 'yaml';
import { DEFAULT_CONFIG_PATHS, DEFAULT_SYSTEM_CONFIG } from './defaults';
import {
  SystemConfigError,
  formatPath,
  type ConfigSource,
  type ValidationIssue,
} from './errors';
import { deepFreeze } from './freeze';
import { assertMcpSecretReferences } from './mcp-secrets';
import { assertTelegramBotTokenReferences } from './telegram-bindings';
import { interpolateEnv, type EnvLike } from './interpolation';
import { SystemConfigSchema, type SystemConfig } from './schema';

export interface LoadOptions {
  /** Explicit document path (defaults to SYSTEM_CONFIG_PATH, then default paths). */
  path?: string;
  /** Repository root used to confine the resolved path. Defaults to cwd. */
  repoRoot?: string;
  /** Environment used for `${VAR}` resolution. Defaults to process.env. */
  env?: EnvLike;
}

export interface LoadResult {
  config: Readonly<SystemConfig>;
  source: ConfigSource;
}

const isWithin = (root: string, target: string): boolean => {
  const rel = relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
};

export function loadSystemConfig(options: LoadOptions = {}): LoadResult {
  const env = options.env ?? process.env;
  const repoRoot = resolve(options.repoRoot ?? process.cwd());
  const explicitRaw = options.path ?? env.SYSTEM_CONFIG_PATH;
  const source: ConfigSource = { path: '', usedDefaults: false, interpolations: [] };

  let resolvedPath: string | null = null;
  if (explicitRaw) {
    resolvedPath = isAbsolute(explicitRaw) ? explicitRaw : resolve(repoRoot, explicitRaw);
    if (!existsSync(resolvedPath)) {
      throw new SystemConfigError('System configuration file not found', [
        { path: 'SYSTEM_CONFIG_PATH', message: `no file at ${explicitRaw}` },
      ], source);
    }
    if (!isWithin(repoRoot, resolvedPath) && env.SYSTEM_CONFIG_ALLOW_OUTSIDE !== 'true') {
      throw new SystemConfigError('System configuration path is outside the repository', [
        { path: 'SYSTEM_CONFIG_PATH', message: 'set SYSTEM_CONFIG_ALLOW_OUTSIDE=true to allow it' },
      ], source);
    }
  } else {
    for (const candidate of DEFAULT_CONFIG_PATHS) {
      const full = resolve(repoRoot, candidate);
      if (existsSync(full)) {
        resolvedPath = full;
        break;
      }
    }
  }

  if (resolvedPath === null) {
    const config = deepFreeze(SystemConfigSchema.parse(DEFAULT_SYSTEM_CONFIG));
    return { config, source: { path: '', usedDefaults: true, interpolations: [] } };
  }
  source.path = resolvedPath;

  let raw: unknown;
  try {
    raw = parse(readFileSync(resolvedPath, 'utf8'));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new SystemConfigError('System configuration document is not valid', [
      { path: 'document', message },
    ], source);
  }

  assertMcpSecretReferences(raw, source);
  assertTelegramBotTokenReferences(raw, source);

  const interpolated = interpolateEnv(raw, env);
  source.interpolations = interpolated.variables;
  if (interpolated.missing.length > 0) {
    const issues: ValidationIssue[] = interpolated.missing.map((name) => ({
      path: `env.${name}`,
      message: 'environment variable is not set',
    }));
    throw new SystemConfigError('System configuration references missing environment variables', issues, source);
  }

  const parsed = SystemConfigSchema.safeParse(interpolated.value);
  if (!parsed.success) {
    const issues: ValidationIssue[] = parsed.error.issues.map((issue) => ({
      path: formatPath(issue.path),
      message: issue.message,
    }));
    throw new SystemConfigError('Invalid system configuration', issues, source);
  }

  return { config: deepFreeze(parsed.data), source };
}
