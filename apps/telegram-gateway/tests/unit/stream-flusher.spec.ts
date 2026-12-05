import { afterEach, describe, expect, it, vi } from 'vitest';
import { StreamFlusher } from '../../src/egress/stream-flusher';

afterEach(() => vi.useRealTimers());

describe('StreamFlusher', () => {
  it('coalesces rapid schedules', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const flusher = new StreamFlusher({ intervalMs: 400, flush: async () => { calls += 1; } });
    flusher.schedule();
    flusher.schedule();
    flusher.schedule();
    expect(calls).toBe(0);
    await vi.advanceTimersByTimeAsync(400);
    expect(calls).toBe(1);
  });

  it('serializes edits so they never overlap', async () => {
    let active = 0;
    let maxActive = 0;
    let calls = 0;
    const flusher = new StreamFlusher({
      intervalMs: 0,
      flush: async () => {
        calls += 1;
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => setTimeout(resolve, 10));
        active -= 1;
      },
    });
    flusher.schedule();
    flusher.schedule();
    await flusher.flush();
    expect(calls).toBeGreaterThanOrEqual(1);
    expect(maxActive).toBe(1);
  });

  it('ignores "message is not modified"', async () => {
    const flusher = new StreamFlusher({
      intervalMs: 0,
      flush: async () => { throw new Error('Bad Request: message is not modified'); },
    });
    await expect(flusher.flush()).resolves.toBeUndefined();
  });

  it('pauses on 429 and resumes without losing the next flush', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const flusher = new StreamFlusher({
      intervalMs: 10,
      flush: async () => {
        calls += 1;
        if (calls === 1) {
          const error = Object.assign(new Error('429'), {
            error_code: 429,
            parameters: { retry_after: 2 },
          });
          throw error;
        }
      },
    });
    flusher.schedule();
    await vi.advanceTimersByTimeAsync(10);
    expect(calls).toBe(1);
    flusher.schedule();
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1200);
    expect(calls).toBe(2);
  });

  it('calls onDeleted for a deleted message', async () => {
    let deleted = false;
    const flusher = new StreamFlusher({
      intervalMs: 0,
      flush: async () => { throw new Error('Bad Request: message to edit not found'); },
      onDeleted: () => { deleted = true; },
    });
    await flusher.flush();
    expect(deleted).toBe(true);
  });
});
