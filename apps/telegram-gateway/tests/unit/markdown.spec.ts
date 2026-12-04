import { describe, expect, it } from 'vitest';
import { renderTelegramHtml } from '../../src/egress/markdown';
import { chunkTelegramHtml } from '../../src/egress/html';

describe('renderTelegramHtml', () => {
  it('converts supported markdown to Telegram HTML', () => {
    expect(renderTelegramHtml('**bold**')).toBe('<b>bold</b>');
    expect(renderTelegramHtml('*italic*')).toBe('<i>italic</i>');
    expect(renderTelegramHtml('~~gone~~')).toBe('<s>gone</s>');
    expect(renderTelegramHtml('`code`')).toBe('<code>code</code>');
    expect(renderTelegramHtml('```ts\nconst x = 1 < 2;\n```')).toBe(
      '<pre>const x = 1 &lt; 2;</pre>',
    );
  });

  it('converts links and degrades unsafe ones', () => {
    expect(renderTelegramHtml('[site](https://example.com)')).toBe(
      '<a href="https://example.com">site</a>',
    );
    expect(renderTelegramHtml('[x](javascript:evil)')).toBe('x');
    expect(renderTelegramHtml('![alt](https://example.com/a.png)')).toBe(
      '<a href="https://example.com/a.png">alt</a>',
    );
  });

  it('normalises headings, lists, quotes and rules', () => {
    expect(renderTelegramHtml('# Title')).toBe('<b>Title</b>');
    expect(renderTelegramHtml('- one\n- two')).toBe('• one\n• two');
    expect(renderTelegramHtml('> quoted')).toBe('▎ quoted');
    expect(renderTelegramHtml('---')).toBe('────────');
  });

  it('escapes raw HTML and strips unsupported markup', () => {
    expect(renderTelegramHtml('<script>alert(1)</script>')).toBe(
      '&lt;script&gt;alert(1)&lt;/script&gt;',
    );
    const table = renderTelegramHtml('| a | b |\n| - | - |\n| 1 | 2 |');
    expect(table).not.toContain('<table>');
    expect(table).toContain('a');
  });

  it('keeps formatting out of code blocks', () => {
    expect(renderTelegramHtml('```\n**not bold**\n```')).toBe('<pre>**not bold**</pre>');
  });
});

describe('chunkTelegramHtml', () => {
  it('never splits an HTML tag and keeps chunks balanced', () => {
    const text = `<b>${'a'.repeat(200)}</b>`;
    const chunks = chunkTelegramHtml(text, 60);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(60);
      const opens = (chunk.match(/<b>/g) ?? []).length;
      const closes = (chunk.match(/<\/b>/g) ?? []).length;
      expect(opens).toBe(closes);
      expect(chunk).not.toMatch(/<[^>]*$/);
    }
  });

  it('reopens tags across chunks', () => {
    const chunks = chunkTelegramHtml(`<code>${'x'.repeat(120)}</code>`, 50);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks.slice(1)) {
      expect(chunk.startsWith('<code>')).toBe(true);
    }
  });
});
