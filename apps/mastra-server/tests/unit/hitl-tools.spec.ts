import { describe, expect, it, vi } from 'vitest';
import { HitlDeniedError } from '@shared/hitl/protocol';
import { createTelegramConfirmTool, createTelegramSelectTool, withApproval } from '../../src/tools/hitl.tool';

describe('HITL tools', () => {
  it('returns the confirmation outcome', async () => {
    const requestConfirm = vi.fn(async () => true);
    const tool = createTelegramConfirmTool({ requestConfirm, requestSelect: vi.fn() });
    const result = await tool.execute!({ context: { prompt: 'Proceed?' } } as never);
    expect(result).toEqual({ approved: true });
    expect(requestConfirm).toHaveBeenCalledWith({ prompt: 'Proceed?' });
  });

  it('returns the selected option', async () => {
    const requestSelect = vi.fn(async () => 'B');
    const tool = createTelegramSelectTool({ requestConfirm: vi.fn(), requestSelect });
    const result = await tool.execute!({ context: { prompt: 'Which?', options: ['A', 'B'] } } as never);
    expect(result).toEqual({ value: 'B' });
  });

  it('gates a tool unconditionally and refuses on denial', async () => {
    const executed = vi.fn(async () => 'ran');
    const tool = { id: 'docs_delete', execute: executed };
    const denied = withApproval(tool, async () => false);
    await expect((denied as { execute: () => Promise<unknown> }).execute()).rejects.toBeInstanceOf(
      HitlDeniedError,
    );
    expect(executed).not.toHaveBeenCalled();

    const approved = withApproval(tool, async () => true);
    await expect((approved as { execute: () => Promise<unknown> }).execute()).resolves.toBe('ran');
    expect(executed).toHaveBeenCalledTimes(1);
  });
});
