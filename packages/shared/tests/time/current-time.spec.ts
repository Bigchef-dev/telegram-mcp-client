import { describe, expect, it } from 'vitest';
import { describeCurrentTime, isValidTimeZone } from '../../src/time/current-time';

describe('current time context', () => {
  it('renders the ISO instant with the local date in the requested zone', () => {
    const at = new Date('2026-12-04T21:21:33.000Z');
    const value = describeCurrentTime(at, 'Europe/Paris');
    expect(value).toContain('2026-12-04T21:21:33.000Z');
    expect(value).toContain('Europe/Paris');
    expect(value).toMatch(/vendredi 4 décembre 2026/);
  });

  it('honours the time zone', () => {
    const at = new Date('2026-12-04T21:21:33.000Z');
    expect(describeCurrentTime(at, 'Pacific/Auckland')).toMatch(/samedi 5 décembre 2026/);
  });

  it('recognises valid IANA zones only', () => {
    expect(isValidTimeZone('Europe/Paris')).toBe(true);
    expect(isValidTimeZone('Not/AZone')).toBe(false);
  });
});
