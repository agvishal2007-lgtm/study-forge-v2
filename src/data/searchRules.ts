/** How search matches and shows results. This file only calculates, so it can be tested directly. */

/** Ignores capitals and accents, and keeps each character in place so matches can be highlighted. */
export const normalize = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export const searchTerms = (query: string) => [...new Set(normalize(query).split(/\s+/).filter(Boolean))];

/** Every word has to appear, in any order. */
export function matches(text: string, terms: string[]): boolean {
  if (terms.length === 0) return false;
  const clean = normalize(text);
  return terms.every((term) => clean.includes(term));
}

export interface Piece {
  text: string;
  match: boolean;
}

/** Splits text so the matching words can be highlighted. */
export function highlight(text: string, terms: string[]): Piece[] {
  if (terms.length === 0 || !text) return text ? [{ text, match: false }] : [];
  const lower = [...text].map((character) => normalize(character)[0] ?? character).join('');
  const hit = new Array<boolean>(text.length).fill(false);
  const chars = [...text];
  if (lower.length !== chars.length) return [{ text, match: false }];
  for (const term of terms) {
    for (let at = lower.indexOf(term); at !== -1; at = lower.indexOf(term, at + 1)) {
      for (let i = at; i < at + term.length; i++) hit[i] = true;
    }
  }
  const pieces: Piece[] = [];
  chars.forEach((character, index) => {
    const previous = pieces[pieces.length - 1];
    if (previous && previous.match === hit[index]) previous.text += character;
    else pieces.push({ text: character, match: hit[index] });
  });
  return pieces;
}

/** A short piece of text around the first match. */
export function snippet(text: string, terms: string[], width = 160): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= width) return flat;
  const clean = normalize(flat);
  const found = terms.map((term) => clean.indexOf(term)).filter((at) => at !== -1);
  const first = found.length > 0 ? Math.min(...found) : 0;
  const start = Math.max(0, first - Math.floor(width / 3));
  const end = Math.min(flat.length, start + width);
  return `${start > 0 ? '…' : ''}${flat.slice(start, end).trim()}${end < flat.length ? '…' : ''}`;
}

export const SEARCH_GROUPS = ['Notes', 'Files', 'Flashcards', 'Practice', 'Planner', 'Calendar', 'Lessons', 'Courses'] as const;
export type SearchGroup = (typeof SEARCH_GROUPS)[number];

export interface Searchable {
  group: SearchGroup;
  title: string;
  body: string;
  to: string;
  detail?: string;
}

export interface SearchHit extends Searchable {
  snippet: string;
}

/** Title matches come first within each group. */
export function runSearch(items: Searchable[], query: string): { group: SearchGroup; hits: SearchHit[] }[] {
  const terms = searchTerms(query);
  if (terms.length === 0) return [];
  return SEARCH_GROUPS
    .map((group) => {
      const found = items.filter((item) => item.group === group && matches(`${item.title} ${item.body}`, terms));
      const sorted = found
        .map((item, index) => ({ item, index, inTitle: matches(item.title, terms) }))
        .sort((a, b) => Number(b.inTitle) - Number(a.inTitle) || a.index - b.index)
        .map(({ item }) => ({ ...item, snippet: snippet(item.body, terms) }));
      return { group, hits: sorted };
    })
    .filter((entry) => entry.hits.length > 0);
}

/** Offer completions from saved titles, with a starting match ahead of a match later in a title. */
export function suggestSearches(items: Searchable[], query: string): string[] {
  const clean = normalize(query.trim()).replace(/\s+/g, ' ');
  if (clean.length < 2) return [];
  const terms = searchTerms(clean);
  const suggestions = new Map<string, { title: string; starts: boolean }>();
  for (const { title } of items) {
    const key = normalize(title.trim()).replace(/\s+/g, ' ');
    if (key.length > 100 || key === clean || suggestions.has(key) || !matches(key, terms)) continue;
    suggestions.set(key, { title: title.trim(), starts: key.startsWith(clean) });
  }
  return [...suggestions.values()]
    .sort((a, b) => Number(b.starts) - Number(a.starts) || a.title.localeCompare(b.title))
    .slice(0, 5)
    .map(({ title }) => title);
}

/** How many letters apart two words are, up to a limit. Two swapped letters count as one slip. */
export function lettersApart(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let two: number[] = [];
  let one = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(one[j] + 1, row[j - 1] + 1, one[j - 1] + same);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], two[j - 2] + 1);
    }
    if (Math.min(...row) > limit) return limit + 1;
    two = one;
    one = row;
  }
  return one[b.length];
}

/**
 * The search a student probably meant, using only words that are really in their saved work, so the
 * suggestion always finds something. Null when nothing saved is close. Short words need to be
 * spelled right: one letter off "cat" is too many other words.
 */
export function didYouMean(items: Pick<Searchable, 'title' | 'body'>[], query: string): string | null {
  const terms = searchTerms(query);
  if (terms.length === 0 || terms.length > 8) return null;
  const seen = new Map<string, number>();
  for (const { title, body } of items) {
    for (const [text, worth] of [[title, 5], [body, 1]] as const) {
      for (const word of normalize(text).match(/[\p{L}\p{N}]+/gu) ?? []) {
        if (word.length >= 3) seen.set(word, (seen.get(word) ?? 0) + worth);
      }
    }
  }
  let changed = false;
  const fixed = terms.map((term) => {
    if (term.length < 4 || items.some((item) => normalize(`${item.title} ${item.body}`).includes(term))) return term;
    const limit = term.length >= 7 ? 2 : 1;
    let best: { word: string; apart: number; count: number } | null = null;
    for (const [word, count] of seen) {
      if (word.length < 4) continue;
      const apart = lettersApart(term, word, limit);
      if (apart > limit) continue;
      if (!best || apart < best.apart || (apart === best.apart && count > best.count)) best = { word, apart, count };
    }
    if (!best) return term;
    changed = true;
    return best.word;
  });
  if (!changed) return null;
  const answer = fixed.join(' ');
  return items.some((item) => matches(`${item.title} ${item.body}`, fixed)) ? answer : null;
}
