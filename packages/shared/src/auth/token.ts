import { SignJWT, jwtVerify } from 'jose';
import {
  AccessClaimsSchema,
  SERVICE_SUBJECT,
  type AccessClaims,
  type VerifiedClaims,
} from './claims';

export const MIN_SECRET_LENGTH = 32;

/** Raised for any token problem; never carries the token or the secret. */
export class TokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TokenError';
  }
}

const keyOf = (secret: string): Uint8Array => {
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new TokenError(`token secret must be at least ${MIN_SECRET_LENGTH} characters`);
  }
  return new TextEncoder().encode(secret);
};

export async function signToken(
  claims: AccessClaims,
  secret: string,
  ttlSeconds: number,
): Promise<string> {
  const parsed = AccessClaimsSchema.parse(claims);
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
    throw new TokenError('ttlSeconds must be a positive integer');
  }
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    roles: parsed.roles,
    chatId: parsed.chatId,
    ...(parsed.agentId ? { agentId: parsed.agentId } : {}),
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(parsed.sub)
    .setIssuedAt(now)
    .setExpirationTime(now + ttlSeconds)
    .sign(keyOf(secret));
}

export async function verifyToken(token: string, secret: string): Promise<VerifiedClaims> {
  let payload: Record<string, unknown>;
  try {
    const result = await jwtVerify(token, keyOf(secret), { algorithms: ['HS256'] });
    payload = result.payload as Record<string, unknown>;
  } catch (error) {
    if (error instanceof TokenError) throw error;
    throw new TokenError('invalid or expired token');
  }

  try {
    const claims = AccessClaimsSchema.parse({
      sub: typeof payload.sub === 'string' ? payload.sub : '',
      roles: payload.roles,
      chatId: payload.chatId,
      ...(typeof payload.agentId === 'string' ? { agentId: payload.agentId } : {}),
    });
    return {
      ...claims,
      iat: typeof payload.iat === 'number' ? payload.iat : 0,
      exp: typeof payload.exp === 'number' ? payload.exp : 0,
    };
  } catch {
    throw new TokenError('invalid token claims');
  }
}

export const isServiceToken = (claims: VerifiedClaims): boolean => claims.sub === SERVICE_SUBJECT;
