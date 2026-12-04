import { describe, expect, it } from 'vitest';
import { maskSecrets, REDACTED, isSecretKey } from '@shared/trace/mask';

describe('maskSecrets', () => {
  it('redacts secret keys at any depth and records paths', () => {
    const input = {
      tool: 'http',
      headers: { authorization: 'Bearer abcdef', 'x-ok': 'fine' },
      access_token: 'zzz',
      maxTokens: 1024,
    };
    const { value, fields } = maskSecrets(input);
    const v = value as Record<string, unknown>;
    expect((v.headers as Record<string, unknown>).authorization).toBe(REDACTED);
    expect((v.headers as Record<string, unknown>)['x-ok']).toBe('fine');
    expect(v.access_token).toBe(REDACTED);
    expect(v.maxTokens).toBe(1024);
    expect(fields).toContain('headers.authorization');
    expect(fields).toContain('access_token');
  });

  it('redacts secret-looking values', () => {
    const { value } = maskSecrets({ note: 'sk-ABCDEFGHIJKLMNOP1234' });
    expect((value as Record<string, unknown>).note).toBe(REDACTED);
  });

  it('does not treat maxTokens as a secret key', () => {
    expect(isSecretKey('maxTokens')).toBe(false);
    expect(isSecretKey('access_token')).toBe(true);
  });
});
