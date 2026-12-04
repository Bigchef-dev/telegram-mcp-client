import { describe, expect, it } from 'vitest';
import { SystemConfigSchema } from '../../src/config/schema';
import { validConfig } from './fixtures';

describe('SystemConfigSchema', () => {
  it('accepts a valid document and applies defaults', () => {
    const parsed = SystemConfigSchema.safeParse({
      version: 1,
      mastra: { defaultAgent: 'a', agents: [{ id: 'a', name: 'A', model: 'm' }] },
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.gateway.debounceMs).toBe(400);
      expect(parsed.data.gateway.maxHistoryMessages).toBe(20);
      expect(parsed.data.gateway.ocr.enabled).toBe(false);
      expect(parsed.data.mastra.agents[0]?.allowedRoles).toEqual([]);
    }
  });

  it('rejects a wrong type', () => {
    const doc = validConfig();
    (doc.gateway as Record<string, unknown>).debounceMs = 'fast';
    expect(SystemConfigSchema.safeParse(doc).success).toBe(false);
  });

  it('rejects out-of-range values', () => {
    const doc = validConfig();
    (doc.gateway as Record<string, unknown>).debounceMs = 9000;
    expect(SystemConfigSchema.safeParse(doc).success).toBe(false);
  });

  it('accepts optional agent instructions and rejects oversized ones', () => {
    const doc = validConfig();
    (doc.mastra as Record<string, unknown>).agents = [
      { id: 'assistant-general', name: 'A', model: 'm', instructions: 'Be concise.' },
    ];
    expect(SystemConfigSchema.safeParse(doc).success).toBe(true);

    const tooLong = validConfig();
    (tooLong.mastra as Record<string, unknown>).agents = [
      { id: 'assistant-general', name: 'A', model: 'm', instructions: 'x'.repeat(8001) },
    ];
    expect(SystemConfigSchema.safeParse(tooLong).success).toBe(false);
  });

  it('rejects secret-like values in the document', () => {
    const doc = validConfig();
    (doc.mastra as Record<string, unknown>).agents = [
      { id: 'assistant-general', name: 'A', model: 'm', instructions: 'use sk-abcdefghijklmnop1234' },
    ];
    const result = SystemConfigSchema.safeParse(doc);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => /secret/.test(i.message))).toBe(true);
    }
  });

  it('rejects an invalid agent id slug', () => {
    const doc = validConfig();
    (doc.mastra as Record<string, unknown>).agents = [{ id: 'Bad ID', name: 'A', model: 'm' }];
    expect(SystemConfigSchema.safeParse(doc).success).toBe(false);
  });
});
