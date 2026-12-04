import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import type { ZodIssue } from 'zod';
import { parse } from 'yaml';
import { DEFAULT_CONFIG_PATHS, DEFAULT_SYSTEM_CONFIG } from './defaults';
import { SystemConfigError, formatPath, type ConfigSource, type ValidationIssue } from './errors';
import { deepFreeze } from './freeze';
import { collectVerifyKeyNames, resolveNamedEnv } from './interpolate-env';
import { assertMcpSecretReferences } from './mcp-secrets';
import { assertSecretReferences } from './secret-references';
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
  /** Non-fatal configuration problems (never contain values). */
  warnings: string[];
}

/** Expands union failures into the closest branch's field-level issues (FR-005). */
const toValidationIssues = (issues: readonly ZodIssue[], depth = 0): ValidationIssue[] =>
  issues.flatMap((issue) => {
    if (issue.code !== 'invalid_union' || depth >= 4) {
      return [{ path: formatPath(issue.path), message: issue.message }];
    }
    const closest = [...issue.unionErrors].sort((a, b) => a.issues.length - b.issues.length)[0];
    if (!closest || closest.issues.length === 0) {
      return [{ path: formatPath(issue.path), message: issue.message }];
    }
    return toValidationIssues(closest.issues, depth + 1);
  });

const isWithin = (root: string, target: string): boolean => {
  const rel = relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
};

/** Inline A2A peers without a verification key still start but cannot be delegated to. */
const peerWarnings = (raw: unknown): string[] => {
  const warnings: string[] = [];
  const agents = (raw as { mastra?: { agents?: unknown } }).mastra?.agents;
  if (!Array.isArray(agents)) return warnings;
  agents.forEach((agent, index) => {
    const record = agent as Record<string, unknown>;
    const peers = record.a2aPeers;
    if (!Array.isArray(peers)) return;
    const id = typeof record.id === 'string' ? record.id : String(index);
    peers.forEach((peer) => {
      const peerRecord = peer as Record<string, unknown>;
      if (typeof peerRecord.verifyKeyEnv !== 'string') {
        const peerId = typeof peerRecord.id === 'string' ? peerRecord.id : '?';
        warnings.push(
          `mastra.agents.${id}.a2aPeers.${peerId}: no verifyKeyEnv; delegations to this peer will be refused`,
        );
      }
    });
  });
  return warnings;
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
      throw new SystemConfigError(
        'System configuration file not found',
        [{ path: 'SYSTEM_CONFIG_PATH', message: `no file at ${explicitRaw}` }],
        source,
      );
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
    return { config, source: { path: '', usedDefaults: true, interpolations: [] }, warnings: [] };
  }
  source.path = resolvedPath;

  let raw: unknown;
  try {
    // `uniqueKeys` reports duplicate YAML keys instead of silently keeping the last one.
    raw = parse(readFileSync(resolvedPath, 'utf8'), { uniqueKeys: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new SystemConfigError('System configuration document is not valid', [
      { path: 'document', message },
    ], source);
  }

  assertMcpSecretReferences(raw, source);
  assertSecretReferences(raw, source);

  const warnings = peerWarnings(raw);

  const interpolated = interpolateEnv(raw, env);
  source.interpolations = interpolated.variables;
  if (interpolated.missing.length > 0) {
    const issues: ValidationIssue[] = interpolated.missing.map((name) => ({
      path: `env.${name}`,
      message: 'environment variable is not set',
    }));
    throw new SystemConfigError(
      'System configuration references missing environment variables',
      issues,
      source,
    );
  }

  const namedEnv = resolveNamedEnv(collectVerifyKeyNames(interpolated.value), env);
  if (namedEnv.missing.length > 0) {
    const issues: ValidationIssue[] = namedEnv.missing.map((name) => ({
      path: `env.${name}`,
      message: 'environment variable named by verifyKeyEnv is not set',
    }));
    throw new SystemConfigError(
      'System configuration references missing verification keys',
      issues,
      source,
    );
  }

  const parsed = SystemConfigSchema.safeParse(interpolated.value);
  if (!parsed.success) {
    throw new SystemConfigError(
      'Invalid system configuration',
      toValidationIssues(parsed.error.issues),
      source,
    );
  }

  return { config: deepFreeze(parsed.data), source, warnings };
}
