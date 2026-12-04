import { describe, expect, it } from 'vitest';
import { SystemConfigSchema } from '../../src/config/schema';

describe('schema version', () => {
  it('only accepts version 1', () => {
    const doc = {
      version: 2,
      mastra: { defaultAgent: 'a', agents: [{ id: 'a', name: 'A', model: 'm' }] },
    };
    expect(SystemConfigSchema.safeParse(doc).success).toBe(false);
  });
});
