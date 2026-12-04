import { describe, expect, it } from 'vitest';
import { interpolateEnv } from '../../src/config/interpolation';

describe('interpolation secret safety', () => {
  it('never includes the resolved value when a variable is missing', () => {
    const result = interpolateEnv({ token: '${API_SECRET}' }, { OTHER: 'super-secret-value' });
    expect(result.missing).toEqual(['API_SECRET']);
    expect(JSON.stringify(result)).not.toContain('super-secret-value');
  });
});
