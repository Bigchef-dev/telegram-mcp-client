import { describe, expect, it, vi } from 'vitest';
import { checkBotTokens, sanitizeError } from '../../src/health/check';

describe('getMe healthcheck', () => {
  it('is healthy when every token resolves to a bot', async () => {
    let clock = 0;
    const result = await checkBotTokens(
      [
        { label: 'default', token: '111:aaa' },
        { label: 'calendar', token: '222:bbb' },
      ],
      async (token) => {
        clock += 5;
        return token === '111:aaa'
          ? { id: 111, username: 'main_bot' }
          : { id: 222, username: 'calendar_bot' };
      },
      () => clock,
    );
    expect(result.ok).toBe(true);
    expect(result.bots.map(({ label, ok, username }) => ({ label, ok, username }))).toEqual([
      { label: 'default', ok: true, username: 'main_bot' },
      { label: 'calendar', ok: true, username: 'calendar_bot' },
    ]);
    expect(result.bots.every((bot) => bot.latencyMs >= 0)).toBe(true);
  });

  it('is unhealthy as soon as one token is rejected', async () => {
    const result = await checkBotTokens(
      [
        { label: 'default', token: '111:aaa' },
        { label: 'calendar', token: '222:bbb' },
      ],
      async (token) => {
        if (token === '222:bbb') throw new Error("Call to 'getMe' failed with 401: Unauthorized");
        return { id: 111, username: 'main_bot' };
      },
    );
    expect(result.ok).toBe(false);
    expect(result.bots[1]).toMatchObject({
      label: 'calendar',
      ok: false,
      error: expect.stringContaining('401'),
    });
  });

  it('never leaks the token in the error message', async () => {
    const result = await checkBotTokens([{ label: 'calendar', token: '123456:secret-token-value' }], async () => {
      throw new Error('request failed for 123456:secret-token-value');
    });
    expect(result.bots[0]?.error).toBe('request failed for [bot-token]');
    expect(JSON.stringify(result)).not.toContain('secret-token-value');
    expect(sanitizeError(new Error('boom 123456:secret-token-value'))).toBe('boom [bot-token]');
  });

  it('is unhealthy without a declared bot', async () => {
    const getMe = vi.fn();
    const result = await checkBotTokens([], getMe);
    expect(result.ok).toBe(false);
    expect(getMe).not.toHaveBeenCalled();
  });

  it('rejects an invalid getMe payload', async () => {
    const result = await checkBotTokens([{ label: 'x', token: '1:a' }], async () => ({
      id: 0,
    }));
    expect(result.ok).toBe(false);
    expect(result.bots[0]?.error).toMatch(/invalid getMe response/);
  });
});
