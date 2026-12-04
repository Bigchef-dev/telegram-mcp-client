import { afterEach, describe, expect, it, vi } from 'vitest';
import { HitlRegistry } from '../../src/hitl/registry';

const input = { kind: 'confirm' as const, threadId: '1:2', userId: '2', agentId: 'a' };

describe('HITL registry', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('resolves a pending suspension', async () => {
    const registry = new HitlRegistry(60);
    const suspension = registry.create(input);
    expect(registry.owner(suspension.suspensionId)?.userId).toBe('2');
    expect(registry.complete(suspension.suspensionId, { suspensionId: suspension.suspensionId, decision: 'approve' })).toBe('ok');
    await expect(suspension.decision).resolves.toMatchObject({ decision: 'approve' });
    expect(registry.size).toBe(0);
  });

  it('reports unknown and double completions', async () => {
    const registry = new HitlRegistry(60);
    const suspension = registry.create(input);
    registry.complete(suspension.suspensionId, { suspensionId: suspension.suspensionId, decision: 'deny' });
    await suspension.decision;
    expect(registry.complete(suspension.suspensionId, { suspensionId: suspension.suspensionId, decision: 'approve' })).toBe('unknown');
    expect(registry.complete('nope', { suspensionId: 'nope', decision: 'approve' })).toBe('unknown');
  });

  it('expires to deny and refuses late decisions', async () => {
    vi.useFakeTimers();
    const registry = new HitlRegistry(30);
    const suspension = registry.create(input);
    vi.advanceTimersByTime(30_000);
    await expect(suspension.decision).resolves.toMatchObject({ decision: 'deny' });
    expect(registry.complete(suspension.suspensionId, { suspensionId: suspension.suspensionId, decision: 'approve' })).toBe('expired');
  });

  it('clears every pending suspension on shutdown', async () => {
    const registry = new HitlRegistry(60);
    const first = registry.create(input);
    const second = registry.create(input);
    registry.clearAll();
    await expect(first.decision).resolves.toMatchObject({ decision: 'deny' });
    await expect(second.decision).resolves.toMatchObject({ decision: 'deny' });
    expect(registry.size).toBe(0);
  });
});
