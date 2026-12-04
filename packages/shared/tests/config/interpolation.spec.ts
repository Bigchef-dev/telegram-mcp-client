import { describe, expect, it } from 'vitest';
import { interpolateEnv } from '../../src/config/interpolation';

describe('interpolateEnv', () => {
  it('resolves variables in nested structures', () => {
    const result = interpolateEnv(
      { a: '${HOST}', list: ['${HOST}:${PORT}'] },
      { HOST: 'localhost', PORT: '8080' },
    );
    expect(result.value).toEqual({ a: 'localhost', list: ['localhost:8080'] });
    expect(result.variables).toEqual(['HOST', 'PORT']);
    expect(result.missing).toEqual([]);
  });

  it('supports the $${VAR} escape', () => {
    const result = interpolateEnv('$${KEEP}', {});
    expect(result.value).toBe('${KEEP}');
    expect(result.variables).toEqual([]);
    expect(result.missing).toEqual([]);
  });

  it('reports missing variables without their values', () => {
    const result = interpolateEnv({ a: '${MISSING}' }, {});
    expect(result.missing).toEqual(['MISSING']);
    expect(JSON.stringify(result)).not.toContain('secret');
  });
});
