import { describe, expect, it } from 'vitest';
import { SystemConfigSchema } from '../../src/config/schema';
import { validConfig } from './fixtures';

describe('strict configuration schema', () => {
  it('rejects unknown keys at the root', () => {
    const doc = { ...validConfig(), extra: true };
    expect(SystemConfigSchema.safeParse(doc).success).toBe(false);
  });

  it('rejects unknown nested keys', () => {
    const doc = validConfig();
    (doc.gateway as Record<string, unknown>).unknownKey = true;
    expect(SystemConfigSchema.safeParse(doc).success).toBe(false);

    const doc2 = validConfig();
    const agents = (doc2.mastra as Record<string, unknown>).agents as Array<Record<string, unknown>>;
    agents[0] = { ...agents[0], typo: 1 };
    expect(SystemConfigSchema.safeParse(doc2).success).toBe(false);
  });
});
