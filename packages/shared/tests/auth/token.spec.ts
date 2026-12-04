import { describe, expect, it } from 'vitest';
import { SERVICE_SUBJECT } from '../../src/auth/claims';
import { TokenError, signToken, verifyToken } from '../../src/auth/token';

const SECRET = 'a'.repeat(40);
const claims = { sub: '987654321', roles: ['developer'], chatId: '987654321' };

describe('access tokens', () => {
  it('round-trips claims', async () => {
    const token = await signToken(claims, SECRET, 300);
    const verified = await verifyToken(token, SECRET);
    expect(verified.sub).toBe('987654321');
    expect(verified.roles).toEqual(['developer']);
    expect(verified.chatId).toBe('987654321');
    expect(verified.exp).toBeGreaterThan(verified.iat);
  });

  it('accepts the service subject', async () => {
    const token = await signToken({ ...claims, sub: SERVICE_SUBJECT }, SECRET, 60);
    await expect(verifyToken(token, SECRET)).resolves.toMatchObject({ sub: SERVICE_SUBJECT });
  });

  it('rejects a tampered token', async () => {
    const token = await signToken(claims, SECRET, 300);
    const tampered = `${token.slice(0, -2)}xy`;
    await expect(verifyToken(tampered, SECRET)).rejects.toBeInstanceOf(TokenError);
  });

  it('rejects a token signed with another secret', async () => {
    const token = await signToken(claims, SECRET, 300);
    await expect(verifyToken(token, 'b'.repeat(40))).rejects.toBeInstanceOf(TokenError);
  });

  it('rejects an expired token', async () => {
    const token = await signToken(claims, SECRET, 1);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await expect(verifyToken(token, SECRET)).rejects.toBeInstanceOf(TokenError);
  });

  it('rejects secrets shorter than 32 characters', async () => {
    await expect(signToken(claims, 'short', 60)).rejects.toBeInstanceOf(TokenError);
  });

  it('rejects malformed claims', async () => {
    await expect(
      signToken({ sub: '', roles: [], chatId: 'x' } as never, SECRET, 60),
    ).rejects.toBeDefined();
  });
});
