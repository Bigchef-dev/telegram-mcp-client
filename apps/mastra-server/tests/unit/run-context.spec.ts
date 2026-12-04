import { describe, expect, it } from 'vitest';
import { renderRunContext, withRunContext } from '../../src/prompt/context';

describe('run context rendering', () => {
  it('renders each entry as "description: value"', () => {
    expect(
      renderRunContext([
        { description: 'current_datetime', value: '2026-12-04T21:21:33.000Z (Europe/Paris)' },
      ]),
    ).toBe('current_datetime: 2026-12-04T21:21:33.000Z (Europe/Paris)');
  });

  it('falls back to "context" when the entry has no description', () => {
    expect(renderRunContext([{ value: 'x' }])).toBe('context: x');
  });

  it('ignores entries without a value', () => {
    expect(renderRunContext([{ description: 'empty' }])).toBe('');
  });

  it('prepends the context to the user text', () => {
    expect(withRunContext('demain 18h', [{ description: 'current_datetime', value: 'now' }])).toBe(
      'current_datetime: now\n\ndemain 18h',
    );
  });

  it('leaves the text untouched without context', () => {
    expect(withRunContext('demain 18h', undefined)).toBe('demain 18h');
    expect(withRunContext('demain 18h', [])).toBe('demain 18h');
  });
});
