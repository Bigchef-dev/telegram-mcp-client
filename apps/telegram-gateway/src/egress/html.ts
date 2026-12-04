export const MAX_MESSAGE_LENGTH = 4096;

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Splits already-escaped HTML text into chunks of at most `limit` characters,
 * never cutting in the middle of an HTML entity (e.g. `&amp;`).
 */
export function chunkEscapedHtml(text: string, limit: number = MAX_MESSAGE_LENGTH): string[] {
  if (text.length <= limit) return [text];
  const chunks: string[] = [];
  let index = 0;
  while (index < text.length) {
    let end = Math.min(index + limit, text.length);
    if (end < text.length) {
      const amp = text.lastIndexOf('&', end - 1);
      if (amp >= index) {
        const semi = text.indexOf(';', amp);
        if (semi >= end) {
          end = amp > index ? amp : end;
        }
      }
    }
    if (end <= index) end = Math.min(index + limit, text.length);
    chunks.push(text.slice(index, end));
    index = end;
  }
  return chunks;
}

const VOID_TAGS = new Set(['br', 'hr', 'img']);

const tokenizeHtml = (html: string): string[] => {
  const tokens: string[] = [];
  let i = 0;
  while (i < html.length) {
    const ch = html.charAt(i);
    if (ch === '<') {
      const end = html.indexOf('>', i);
      if (end !== -1 && /^<\/?[a-zA-Z]/.test(html.slice(i, end + 1))) {
        tokens.push(html.slice(i, end + 1));
        i = end + 1;
        continue;
      }
    }
    if (ch === '&') {
      const entity = /^&[a-zA-Z#0-9]+;/.exec(html.slice(i));
      if (entity) {
        tokens.push(entity[0]);
        i += entity[0].length;
        continue;
      }
    }
    let j = i + 1;
    while (j < html.length && html.charAt(j) !== '<' && html.charAt(j) !== '&') j += 1;
    tokens.push(html.slice(i, j));
    i = j;
  }
  return tokens;
};

const tagNameOf = (token: string): string => {
  const match = /^<\/?\s*([a-zA-Z][a-zA-Z0-9]*)/.exec(token);
  return match?.[1]?.toLowerCase() ?? '';
};

/**
 * Splits Telegram HTML into chunks of at most `limit` characters without
 * cutting a tag or an entity. Open tags are closed at the end of a chunk and
 * reopened at the start of the next one so every chunk is valid HTML.
 */
export function chunkTelegramHtml(text: string, limit: number = MAX_MESSAGE_LENGTH): string[] {
  if (text.length <= limit) return [text];

  const tokens = tokenizeHtml(text);
  const chunks: string[] = [];
  const open: string[] = [];
  let current = '';

  const closing = (): string => open.map((tag) => `</${tag}>`).join('');
  const reopening = (): string => open.map((tag) => `<${tag}>`).join('');
  const flush = (): void => {
    if (current.length === 0) return;
    chunks.push(current + closing());
    current = '';
  };
  const flushAndReopen = (): void => {
    flush();
    current = reopening();
  };

  const appendText = (piece: string): void => {
    let rest = piece;
    while (rest.length > 0) {
      let available = limit - current.length - closing().length;
      if (available <= 0) {
        flushAndReopen();
        available = limit - current.length - closing().length;
      }
      const size = Math.max(1, available);
      current += rest.slice(0, size);
      rest = rest.slice(size);
      if (rest.length > 0) flushAndReopen();
    }
  };

  for (const token of tokens) {
    if (!token.startsWith('<')) {
      appendText(token);
      continue;
    }
    if (token.startsWith('</')) {
      if (current.length + token.length > limit) flushAndReopen();
      current += token;
      const name = tagNameOf(token);
      const index = open.lastIndexOf(name);
      if (index !== -1) open.splice(index, 1);
      continue;
    }
    const name = tagNameOf(token);
    const isVoid = !name || VOID_TAGS.has(name) || /\/>$/.test(token);
    const extraClosing = isVoid ? 0 : name.length + 3;
    if (current.length + token.length + closing().length + extraClosing > limit) flushAndReopen();
    current += token;
    if (!isVoid) open.push(name);
  }

  if (current.length > 0) chunks.push(current + closing());
  return chunks.length > 0 ? chunks : [''];
}
