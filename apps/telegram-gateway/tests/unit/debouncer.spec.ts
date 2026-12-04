import { afterEach, describe, expect, it, vi } from 'vitest';
import { Debouncer } from '../../src/egress/debouncer';

afterEach(() => vi.useRealTimers());

describe('Debouncer', () => {
  it('coalesces rapid schedules into a single trailing call', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const debouncer = new Debouncer(400, () => {
      calls += 1;
    });
    debouncer.schedule();
    debouncer.schedule();
    debouncer.schedule();
    expect(calls).toBe(0);
    await vi.advanceTimersByTimeAsync(400);
    expect(calls).toBe(1);
  });

  it('flush runs the callback immediately', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const debouncer = new Debouncer(400, () => {
      calls += 1;
    });
    debouncer.schedule();
    await debouncer.flush();
    expect(calls).toBe(1);
  });
});
