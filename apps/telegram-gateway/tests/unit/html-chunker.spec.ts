import { describe, expect, it } from 'vitest';
import { chunkEscapedHtml, escapeHtml, MAX_MESSAGE_LENGTH } from '../../src/egress/html';

describe('html', () => {
  it('escapes special characters', () => {
    expect(escapeHtml('<a>&')).toBe('&lt;a&gt;&amp;');
  });

  it('never cuts an HTML entity across chunks', () => {
    const text = `${'a'.repeat(4090)}&amp;${'b'.repeat(20)}`;
    const chunks = chunkEscapedHtml(text, MAX_MESSAGE_LENGTH);
    expect(chunks.join('')).toBe(text);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(MAX_MESSAGE_LENGTH);
    // the entity must remain intact within a single chunk (never split)
    expect(chunks.some((c) => c.includes('&amp;'))).toBe(true);
    for (const chunk of chunks) expect(/&[a-zA-Z#0-9]*$/.test(chunk)).toBe(false);
  });

  it('splits long plain text into ordered chunks', () => {
    const text = 'x'.repeat(9000);
    const chunks = chunkEscapedHtml(text);
    expect(chunks.length).toBe(3);
    expect(chunks.join('')).toBe(text);
  });
});
