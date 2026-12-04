import { describe, expect, it } from 'vitest';
import { SystemConfigError, formatConfigError, formatPath } from '../../src/config/errors';

describe('config errors', () => {
  it('formats paths with indexes', () => {
    expect(formatPath(['mastra', 'agents', 1, 'model'])).toBe('mastra.agents[1].model');
  });

  it('formats an error with ordered issues and no values', () => {
    const error = new SystemConfigError(
      'Invalid system configuration',
      [
        { path: 'gateway.debounceMs', message: 'expected a number' },
        { path: 'mastra.defaultAgent', message: 'references unknown agent' },
      ],
      { path: 'config/system.yaml', usedDefaults: false, interpolations: [] },
    );
    const text = formatConfigError(error);
    expect(text).toContain('gateway.debounceMs');
    expect(text.indexOf('gateway.debounceMs')).toBeLessThan(text.indexOf('mastra.defaultAgent'));
    expect(text).not.toContain('super-secret');
  });
});
