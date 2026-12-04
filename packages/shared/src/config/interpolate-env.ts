import type { EnvLike } from './interpolation';

export interface NamedEnvResolution {
  values: Record<string, string>;
  /** Referenced variable names that are not set (never their values). */
  missing: string[];
}

/** Resolves environment variables referenced by NAME (e.g. `verifyKeyEnv`). */
export function resolveNamedEnv(names: readonly string[], env: EnvLike): NamedEnvResolution {
  const values: Record<string, string> = {};
  const missing: string[] = [];
  for (const name of [...new Set(names)].sort()) {
    const value = env[name];
    if (value === undefined || value === '') {
      missing.push(name);
      continue;
    }
    values[name] = value;
  }
  return { values, missing };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Collects every `verifyKeyEnv` declared on catalogue agents and inline peers. */
export function collectVerifyKeyNames(raw: unknown): string[] {
  if (!isRecord(raw) || !isRecord(raw.mastra) || !Array.isArray(raw.mastra.agents)) return [];
  const names: string[] = [];
  for (const agent of raw.mastra.agents) {
    if (!isRecord(agent)) continue;
    if (typeof agent.verifyKeyEnv === 'string') names.push(agent.verifyKeyEnv);
    if (Array.isArray(agent.a2aPeers)) {
      for (const peer of agent.a2aPeers) {
        if (isRecord(peer) && typeof peer.verifyKeyEnv === 'string') names.push(peer.verifyKeyEnv);
      }
    }
  }
  return names;
}
