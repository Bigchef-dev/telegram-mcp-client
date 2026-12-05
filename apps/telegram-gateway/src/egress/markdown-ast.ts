import { marked, type Token, type Tokens } from 'marked';
import { escapeHtml } from './html';

const safeUrl = (raw: string | null | undefined): string | null => {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/["'<>\s]/g, '');
  return /^(https?:\/\/|tg:\/\/|mailto:)/i.test(cleaned) ? cleaned : null;
};

const href = (url: string): string => escapeHtml(url).replace(/"/g, '&quot;');

const renderInline = (tokens: Token[] | undefined): string =>
  (tokens ?? []).map(renderToken).join('');

const renderList = (token: Tokens.List): string => {
  const lines = token.items.map((item, index) => {
    const marker = token.ordered ? `${Number(token.start || 1) + index}. ` : '• ';
    return `${marker}${renderInline(item.tokens).trim()}`;
  });
  return `${lines.join('\n')}\n\n`;
};

const renderTable = (token: Tokens.Table): string => {
  const header = token.header.map((cell) => renderInline(cell.tokens).trim()).join(' | ');
  const rows = token.rows.map((row) =>
    row.map((cell) => renderInline(cell.tokens).trim()).join(' | '),
  );
  return [header, ...rows].filter(Boolean).join('\n') + '\n\n';
};

const renderToken = (token: Token): string => {
  switch (token.type) {
    case 'space':
      return '';
    case 'escape':
      return escapeHtml((token as Tokens.Escape).text);
    case 'text': {
      const value = token as Tokens.Text;
      return value.tokens ? renderInline(value.tokens) : escapeHtml(value.text);
    }
    case 'strong':
      return `<b>${renderInline((token as Tokens.Strong).tokens)}</b>`;
    case 'em':
      return `<i>${renderInline((token as Tokens.Em).tokens)}</i>`;
    case 'del':
      return `<s>${renderInline((token as Tokens.Del).tokens)}</s>`;
    case 'codespan':
      return `<code>${escapeHtml((token as Tokens.Codespan).text)}</code>`;
    case 'br':
      return '\n';
    case 'link': {
      const link = token as Tokens.Link;
      const label = renderInline(link.tokens) || escapeHtml(link.text);
      const url = safeUrl(link.href);
      return url ? `<a href="${href(url)}">${label}</a>` : label;
    }
    case 'image': {
      const image = token as Tokens.Image;
      const label = escapeHtml(image.text || 'image');
      const url = safeUrl(image.href);
      return url ? `<a href="${href(url)}">${label}</a>` : label;
    }
    case 'paragraph':
      return `${renderInline((token as Tokens.Paragraph).tokens)}\n\n`;
    case 'heading':
      return `<b>${renderInline((token as Tokens.Heading).tokens)}</b>\n\n`;
    case 'code': {
      const code = token as Tokens.Code;
      const language = code.lang ? ` class="language-${escapeHtml(code.lang)}"` : '';
      return `<pre><code${language}>${escapeHtml(code.text)}</code></pre>\n\n`;
    }
    case 'blockquote':
      return `<blockquote>${renderInline((token as Tokens.Blockquote).tokens).trim()}</blockquote>\n\n`;
    case 'list':
      return renderList(token as Tokens.List);
    case 'list_item': {
      const item = token as Tokens.ListItem;
      return `${renderInline(item.tokens).trim()}\n`;
    }
    case 'hr':
      return '────────\n\n';
    case 'table':
      return renderTable(token as Tokens.Table);
    case 'html':
      return `${escapeHtml((token as Tokens.HTML).raw)}\n\n`;
    default: {
      const generic = token as Tokens.Generic;
      return generic.tokens ? renderInline(generic.tokens) : escapeHtml(generic.raw ?? '');
    }
  }
};

/** Converts Markdown into the Telegram HTML subset, degrading unsupported constructs to text. */
export const renderTelegramHtmlAst = (markdown: string): string => {
  if (!markdown) return '';
  const tokens = marked.lexer(markdown);
  return tokens
    .map(renderToken)
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};
