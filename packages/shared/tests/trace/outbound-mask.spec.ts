import { describe, expect, it } from 'vitest';
import { maskSecrets } from '../../src/trace/mask';

describe('outbound payload masking', () => {
  it('redacts secret keys and token-looking values', () => {
    const result = maskSecrets({
      kind: 'text',
      text: 'sk-abcdefghijklmnop1234',
      authorization: 'Bearer abc.def.ghi',
      nested: { apiKey: 'secret', keep: 'visible' },
    });
    const value = result.value as Record<string, unknown>;
    expect(value.authorization).toBe('[REDACTED]');
    expect(value.text).toBe('[REDACTED]');
    expect((value.nested as Record<string, unknown>).apiKey).toBe('[REDACTED]');
    expect((value.nested as Record<string, unknown>).keep).toBe('visible');
    expect(result.fields.length).toBeGreaterThanOrEqual(3);
  });
});
