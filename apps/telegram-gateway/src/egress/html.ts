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
