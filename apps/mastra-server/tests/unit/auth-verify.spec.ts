import type { IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import { SERVICE_SUBJECT } from '@shared/auth/claims';
import { signToken } from '@shared/auth/token';
import { AuthError, assertDecisionOwner, authenticateRequest } from '../../src/auth/verify';

const SECRET = 's'.repeat(40);

const request = (authorization?: string): IncomingMessage =>
  ({ headers: authorization ? { authorization } : {} }) as IncomingMessage;

describe('request authentication', () => {
  it('is disabled when no secret is configured (legacy)', async () => {
    await expect(authenticateRequest(request(), undefined)).resolves.toBeNull();
  });

  it('requires a bearer token when a secret is configured', async () => {
    await expect(authenticateRequest(request(), SECRET)).rejects.toMatchObject({ status: 401 });
  });

  it('accepts a valid user token', async () => {
    const token = await signToken({ sub: '222', roles: ['developer'], chatId: '222' }, SECRET, 300);
    await expect(authenticateRequest(request(`Bearer ${token}`), SECRET)).resolves.toMatchObject({
      sub: '222',
      roles: ['developer'],
    });
  });

  it('rejects an invalid token', async () => {
    await expect(
      authenticateRequest(request('Bearer not-a-token'), SECRET),
    ).rejects.toBeInstanceOf(AuthError);
  });

  it('binds decisions to the initiating user', async () => {
    const owner = { sub: '222', roles: [], chatId: '222', iat: 0, exp: 0 };
    expect(() => assertDecisionOwner(owner, '222')).not.toThrow();
    expect(() => assertDecisionOwner(owner, '999')).toThrow(/owner/);
    expect(() =>
      assertDecisionOwner({ ...owner, sub: SERVICE_SUBJECT }, '999'),
    ).not.toThrow();
    expect(() => assertDecisionOwner(null, '222')).not.toThrow();
  });
});
