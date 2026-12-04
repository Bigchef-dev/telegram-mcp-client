import type { IncomingMessage } from 'node:http';
import type { VerifiedClaims } from '@shared/auth/claims';
import { isServiceToken, verifyToken } from '@shared/auth/token';

export class AuthError extends Error {
  constructor(
    readonly status: 401 | 403,
    message: string,
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

export const readBearer = (req: IncomingMessage): string | null => {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1] ?? null;
};

/**
 * Verifies the caller's ephemeral token. When no secret is configured, identity
 * checks are disabled (feature-003 parity, single-user deployments only).
 */
export async function authenticateRequest(
  req: IncomingMessage,
  secret: string | undefined,
): Promise<VerifiedClaims | null> {
  if (!secret) return null;
  const token = readBearer(req);
  if (!token) throw new AuthError(401, 'missing bearer token');
  try {
    return await verifyToken(token, secret);
  } catch {
    throw new AuthError(401, 'invalid or expired token');
  }
}

/** Only the initiating user (or the internal service token) may decide. */
export function assertDecisionOwner(claims: VerifiedClaims | null, ownerUserId: string): void {
  if (!claims || isServiceToken(claims)) return;
  if (claims.sub !== ownerUserId) throw new AuthError(403, 'not the owner of this suspension');
}
