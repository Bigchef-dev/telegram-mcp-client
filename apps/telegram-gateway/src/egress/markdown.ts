import { escapeHtml } from './html';

/**
 * Purifies agent Markdown into the subset Telegram accepts in HTML parse mode.
 * Unsupported constructs (tables, raw HTML, images, HTML headings…) are
 * degraded to plain text instead of being sent verbatim, which would make
 * Telegram reject the message.
 */
export function renderTelegramHtml(markdown: string): string {
  if (!markdown) return '';

  const codeBlocks: string[] = [];
  let text = markdown.replace(/```[^\n]*\n?([\s\S]*?)```/g, (_match, code: string) => {
    const index = codeBlocks.push(`<pre>${escapeHtml(code.replace(/\n$/, ''))}</pre>`) - 1;
    return `\u0000C${index}\u0000`;
  });

  text = escapeHtml(text);

  const inlineCode: string[] = [];
  text = text.replace(/`([^`\n]+)`/g, (_match, code: string) => {
    const index = inlineCode.push(`<code>${code}</code>`) - 1;
    return `\u0000I${index}\u0000`;
  });

  const safeUrl = (url: string): string | null => {
    const cleaned = url.trim().replace(/["'<>\s]/g, '');
    return /^(https?:\/\/|tg:\/\/|mailto:)/i.test(cleaned) ? cleaned : null;
  };

  // Images and links -> safe anchors (or plain label when the URL is unsafe).
  text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_match, alt: string, url: string) => {
    const safe = safeUrl(url);
    if (!safe) return alt;
    return `<a href="${safe}">${alt || safe}</a>`;
  });
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_match, label: string, url: string) => {
    const safe = safeUrl(url);
    return safe ? `<a href="${safe}">${label}</a>` : label;
  });

  text = text
    .split('\n')
    .map((line) => {
      const heading = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line);
      if (heading) return `<b>${heading[1]}</b>`;
      const quote = /^\s{0,3}&gt;\s?(.*)$/.exec(line);
      if (quote) return `▎ ${quote[1]}`;
      const list = /^\s*[-*+]\s+(.*)$/.exec(line) ?? /^\s*\d+\.\s+(.*)$/.exec(line);
      if (list) return `• ${list[1]}`;
      if (/^\s*([-*_])\1{2,}\s*$/.test(line)) return '────────';
      return line;
    })
    .join('\n');

  text = text
    .replace(/\*\*([^*\n]+?)\*\*/g, '<b>$1</b>')
    .replace(/__([^_\n]+?)__/g, '<b>$1</b>')
    .replace(/~~([^~\n]+?)~~/g, '<s>$1</s>')
    .replace(/(^|[^*\w])\*([^*\n]+?)\*(?![*\w])/g, '$1<i>$2</i>')
    .replace(/(^|[^_\w])_([^_\n]+?)_(?![_\w])/g, '$1<i>$2</i>');

  text = text
    .replace(/\u0000I(\d+)\u0000/g, (_match, index: string) => inlineCode[Number(index)] ?? '')
    .replace(/\u0000C(\d+)\u0000/g, (_match, index: string) => codeBlocks[Number(index)] ?? '');

  return text.replace(/\u0000/g, '');
}
