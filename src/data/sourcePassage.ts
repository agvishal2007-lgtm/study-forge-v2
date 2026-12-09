const maxOffset = 60_000;
const maxSpan = 480;

export type SourcePassage = { start: number; end: number; stamp: string };

function stamp(text: string): string {
  // A lightweight version check, not an authentication or access check.
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function parseSourcePassage(token: string | null | undefined): SourcePassage | null {
  const parts = /^([0-9]{1,5})\.([0-9]{1,3})\.([0-9a-f]{8})$/u.exec(token ?? '');
  if (!parts) return null;
  const start = Number(parts[1]);
  const length = Number(parts[2]);
  if (!length || length > maxSpan || start + length > maxOffset) return null;
  return { start, end: start + length, stamp: parts[3] };
}

export function resolveSourcePassage(text: string, token: string): SourcePassage | null {
  const range = parseSourcePassage(token);
  if (!range || range.end > text.length || stamp(text.slice(range.start, range.end)) !== range.stamp) return null;
  return range;
}

export function citationSourceUrl(original: string, start: number, quote: string): string | null {
  const token = `${start}.${quote.length}.${stamp(quote)}`;
  if (!parseSourcePassage(token)) return null;
  let url: URL;
  try { url = new URL(original); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol) ||
      !/^#\/(?:files|notes)\/[A-Za-z0-9_-]{1,128}(?:\?|$)/u.test(url.hash)) return null;
  const [path, query] = url.hash.split('?', 2);
  const params = new URLSearchParams(query);
  params.set('cite', token);
  url.hash = path + '?' + params.toString();
  return url.href;
}

export function citationPdfPage(pages: readonly string[], range: SourcePassage): number | null {
  let start = 0;
  for (let index = 0; index < pages.length; index++) {
    const end = start + pages[index].length;
    if (start <= range.start && range.end <= end) return index + 1;
    start = end + 2; // Matches readPlainText's join between PDF pages.
  }
  return null;
}
