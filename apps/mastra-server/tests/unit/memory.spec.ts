import { describe, expect, it } from 'vitest';
import { LibSqlMemoryAdapter } from '../../src/memory/memory.adapter';

describe('LibSqlMemoryAdapter', () => {
  it('computes a per-agent database path', () => {
    const adapter = new LibSqlMemoryAdapter();
    expect(adapter.getDatabaseFilePath('poll-telegram-assistant')).toBe(
      'file:data/poll-telegram-assistant.db',
    );
  });

  it('reports no active memory before use and after clear', () => {
    const adapter = new LibSqlMemoryAdapter();
    expect(adapter.getStats('a')).toEqual({
      hasMemory: false,
      databaseFile: 'file:data/a.db',
      isActive: false,
    });
    adapter.clear('a');
    expect(adapter.getStats('a').hasMemory).toBe(false);
  });
});
