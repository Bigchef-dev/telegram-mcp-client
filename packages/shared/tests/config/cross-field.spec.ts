import { describe, expect, it } from 'vitest';
import { SystemConfigSchema } from '../../src/config/schema';
import { agent, validConfig } from './fixtures';

describe('cross-field validation', () => {
  it('rejects duplicate agent ids', () => {
    const doc = validConfig();
    (doc.mastra as Record<string, unknown>).agents = [agent(), agent()];
    const result = SystemConfigSchema.safeParse(doc);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => /duplicate agent id/.test(i.message))).toBe(true);
    }
  });

  it('rejects a defaultAgent referencing an unknown agent', () => {
    const doc = validConfig();
    (doc.mastra as Record<string, unknown>).defaultAgent = 'missing';
    const result = SystemConfigSchema.safeParse(doc);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => /unknown agent/.test(i.message))).toBe(true);
    }
  });

  it('requires provider and endpoint when OCR is enabled', () => {
    const doc = validConfig();
    (doc.gateway as Record<string, unknown>).ocr = { enabled: true };
    const result = SystemConfigSchema.safeParse(doc);
    expect(result.success).toBe(false);
    if (!result.success) {
      const paths = result.error.issues.map((i) => i.path.join('.'));
      expect(paths).toContain('gateway.ocr.provider');
      expect(paths).toContain('gateway.ocr.endpoint');
    }
  });

  it('rejects duplicate A2A peer ids', () => {
    const doc = validConfig();
    (doc.mastra as Record<string, unknown>).agents = [
      agent({
        a2aPeers: [
          { id: 'peer', agentCardUrl: 'http://x/.well-known/agent-card.json' },
          { id: 'peer', agentCardUrl: 'http://y/.well-known/agent-card.json' },
        ],
      }),
    ];
    expect(SystemConfigSchema.safeParse(doc).success).toBe(false);
  });
});
