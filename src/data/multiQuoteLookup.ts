type Scope = { id: string; title: string; body: string };
export const QUOTE_SEARCH_LENGTH = 60_000;
export type QuoteHit = { id: string; title: string; before: string; quote: string; after: string; offset: number };

export function findStudyQuote(sources: readonly Scope[], query: string): QuoteHit[] {
  const words = query.trim().slice(0, 300).split(/\s+/u).filter(Boolean);
  if (words.join(' ').length < 4) return [];
  // Only whitespace is flexible. Treat all user characters as literal text.
  const literal = words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
  const result: QuoteHit[] = [];
  for (const input of sources) {
    const text = input.body.slice(0, QUOTE_SEARCH_LENGTH);
    for (const match of text.matchAll(new RegExp(literal, 'giu'))) {
      if (match[0].length > 480) continue;
      const end = match.index + match[0].length;
      result.push({ id:input.id, title:input.title, before:text.slice(Math.max(0,match.index - 70),match.index),
        quote:match[0], after:text.slice(end, end + 70), offset:match.index });
      if (result.length >= 12) return result;
    }
  }
  return result;
}
