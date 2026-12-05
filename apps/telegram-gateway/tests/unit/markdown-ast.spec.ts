import { describe, expect, it } from 'vitest';
import { renderTelegramHtmlAst } from '../../src/egress/markdown-ast';

describe('renderTelegramHtmlAst', () => {
  it('renders the supported Telegram subset', () => {
    expect(renderTelegramHtmlAst('**bold** _em_ ~~del~~ `code`')).toBe(
      '<b>bold</b> <i>em</i> <s>del</s> <code>code</code>',
    );
    expect(renderTelegramHtmlAst('[site](https://example.com)')).toBe(
      '<a href="https://example.com">site</a>',
    );
    expect(renderTelegramHtmlAst('```ts\nconst x = 1 < 2;\n```')).toContain(
      '<pre><code class="language-ts">const x = 1 &lt; 2;</code></pre>',
    );
  });

  it('degrades unsafe links and unsupported constructs', () => {
    expect(renderTelegramHtmlAst('[x](javascript:evil)')).toBe('x');
    expect(renderTelegramHtmlAst('![alt](https://example.com/a.png)')).toBe(
      '<a href="https://example.com/a.png">alt</a>',
    );
    const table = renderTelegramHtmlAst('| a | b |\n|---|---|\n| 1 | 2 |');
    expect(table).not.toContain('<table>');
    expect(table).toContain('a | b');
    expect(table).toContain('1 | 2');
  });

  it('escapes raw HTML and code contents', () => {
    expect(renderTelegramHtmlAst('<script>alert(1)</script>')).toContain(
      '&lt;script&gt;alert(1)&lt;/script&gt;',
    );
    expect(renderTelegramHtmlAst('```\n**not bold**\n```')).toContain('**not bold**');
  });

  it('renders headings, lists and quotes', () => {
    expect(renderTelegramHtmlAst('# Title')).toBe('<b>Title</b>');
    expect(renderTelegramHtmlAst('- one\n- two')).toContain('• one');
    expect(renderTelegramHtmlAst('- one\n- two')).toContain('• two');
    expect(renderTelegramHtmlAst('> quoted')).toContain('<blockquote>quoted</blockquote>');
  });
});
