import { createPublicKey, type JsonWebKey, type KeyObject } from 'node:crypto';
import { flattenedVerify } from 'jose';

export const ACCEPTED_CARD_ALGORITHMS = ['ES256', 'RS256', 'EdDSA'] as const;
const WELL_KNOWN = '/.well-known/';
const CACHE_TTL_MS = 60_000;

export class A2ACardError extends Error {
  constructor(
    readonly code:
      | 'unverified-card'
      | 'unreachable-card'
      | 'no-verification-key'
      | 'invalid-verification-key',
    message: string,
  ) {
    super(message);
    this.name = 'A2ACardError';
  }
}

export interface AgentCardLocation {
  baseUrl: string;
  cardPath: string;
}

/** Splits a declared card URL at `/.well-known/` into the client's base + card path. */
export function splitAgentCardUrl(agentCardUrl: string): AgentCardLocation {
  const index = agentCardUrl.indexOf(WELL_KNOWN);
  if (index <= 0) {
    throw new A2ACardError(
      'unverified-card',
      `agent card URL must contain ${WELL_KNOWN}: ${agentCardUrl}`,
    );
  }
  return {
    baseUrl: agentCardUrl.slice(0, index),
    cardPath: agentCardUrl.slice(index + 1),
  };
}

const b64url = (value: string): string => Buffer.from(value, 'utf8').toString('base64url');

/**
 * JSON Canonicalization Scheme (RFC 8785) subset: sorted object keys and the
 * ECMAScript string/number serialization used by the A2A signing input.
 */
export function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, child]) => child !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, child]) => `${JSON.stringify(key)}:${canonicalize(child)}`).join(',')}}`;
}

export interface AgentCardSignature {
  protected?: unknown;
  signature?: unknown;
}

/** Detached JWS verification over the card without its `signatures` array. */
export async function verifyAgentCardSignature(
  rawCard: Record<string, unknown>,
  publicKey: string,
): Promise<void> {
  const { signatures, ...unsigned } = rawCard;
  if (!Array.isArray(signatures) || signatures.length === 0) {
    throw new A2ACardError('unverified-card', 'agent card has no signature');
  }
  const signature = signatures[0] as AgentCardSignature;
  if (typeof signature?.protected !== 'string' || typeof signature.signature !== 'string') {
    throw new A2ACardError('unverified-card', 'agent card signature is malformed');
  }

  let key: KeyObject;
  try {
    key =
      publicKey.includes('-----BEGIN')
        ? createPublicKey({ key: publicKey, format: 'pem' })
        : createPublicKey({ key: JSON.parse(publicKey) as JsonWebKey, format: 'jwk' });
  } catch {
    throw new A2ACardError('invalid-verification-key', 'verification key could not be parsed');
  }

  try {
    await flattenedVerify(
      {
        protected: signature.protected,
        signature: signature.signature,
        payload: b64url(canonicalize(unsigned)),
      },
      key,
      { algorithms: [...ACCEPTED_CARD_ALGORITHMS] },
    );
  } catch {
    throw new A2ACardError('unverified-card', 'agent card signature could not be verified');
  }
}

export interface VerifiedAgentCard {
  card: Record<string, unknown>;
  serviceUrl: string;
}

const cache = new Map<string, { expiresAt: number; value: VerifiedAgentCard }>();

export interface FetchCardOptions {
  url: string;
  keyEnvName?: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

/**
 * Fetches the raw card and verifies its signature before any delegation.
 * Fails closed: no key, no signature, bad signature, or transport error all refuse.
 */
export async function fetchVerifiedAgentCard(options: FetchCardOptions): Promise<VerifiedAgentCard> {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;

  if (!options.keyEnvName) {
    throw new A2ACardError('no-verification-key', 'no verifyKeyEnv declared for this peer');
  }
  const publicKey = env[options.keyEnvName];
  if (!publicKey) {
    throw new A2ACardError(
      'no-verification-key',
      `environment variable ${options.keyEnvName} is not set`,
    );
  }

  const cached = cache.get(options.url);
  if (cached && cached.expiresAt > now()) return cached.value;

  let response: Response;
  try {
    response = await fetchImpl(options.url, { headers: { accept: 'application/json' } });
  } catch {
    throw new A2ACardError('unreachable-card', 'agent card could not be fetched');
  }
  if (!response.ok) {
    throw new A2ACardError('unreachable-card', `agent card responded with ${response.status}`);
  }

  let rawCard: Record<string, unknown>;
  try {
    rawCard = (await response.json()) as Record<string, unknown>;
  } catch {
    throw new A2ACardError('unverified-card', 'agent card is not valid JSON');
  }
  if (typeof rawCard.url !== 'string' || rawCard.url.length === 0) {
    throw new A2ACardError('unverified-card', 'agent card has no service url');
  }

  await verifyAgentCardSignature(rawCard, publicKey);
  const value: VerifiedAgentCard = { card: rawCard, serviceUrl: rawCard.url };
  cache.set(options.url, { expiresAt: now() + CACHE_TTL_MS, value });
  return value;
}

/** Test helper: forget cached cards. */
export const clearAgentCardCache = (): void => {
  cache.clear();
};
