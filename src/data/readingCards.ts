import { parseOutlineCards } from './studyImports.ts';
import type { PastedCard, PasteResult } from './pasteRules';

export const READING_MAX = 16_000;

/** Keep a navigable page address without including credentials or query parameters. */
export function safeReadingSource(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2048) return '';
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || !url.hostname.includes('.')) return '';
    url.search = '';
    url.hash = '';
    return url.href;
  } catch { return ''; }
}

/** Same-app identifiers never carry private note text or an external destination. */
export function savedNoteSource(value: unknown): string {
  return typeof value === 'string' && /^\/notes\/[a-zA-Z0-9_-]{1,180}$/.test(value) ? value : '';
}

export function savedFileSource(value: unknown): string {
  return typeof value === 'string' && /^\/files\/[a-zA-Z0-9_-]{1,180}$/.test(value) ? value : '';
}
export const savedStudySource = (value: unknown): string => savedNoteSource(value) || savedFileSource(value);
export const studySource = (value: unknown): string => savedStudySource(value) || safeReadingSource(value);

const stop = new Set(['according', 'another', 'because', 'between', 'different', 'following', 'including', 'sometimes', 'therefore', 'through', 'without', 'whatever']);

/** A reading draft never asks a model for a fact. Answers are copied from the selection. */
export function parseReadingCards(raw: string): PasteResult<PastedCard> {
  const text = raw.slice(0, READING_MAX).trim();
  if (/^\s*(#{1,6}\s|q(?:uestion)?\s*:)|\{\{/im.test(text)) return parseOutlineCards(text);
  const items: PastedCard[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  for (const line of text.split(/\r?\n/).map((one) => one.trim()).filter(Boolean)) {
    for (const sentence of line.split(/(?<=[.!?])\s+/)) {
      if (items.length >= 24 || sentence.length < 26 || sentence.length > 400) { skipped.push(sentence); continue; }
      const words = [...sentence.matchAll(/\p{L}{6,}/gu)];
      const word = [...words].reverse().find((entry) => {
        const key = entry[0].toLowerCase();
        return !stop.has(key) && words.filter((other) => other[0].toLowerCase() === key).length === 1;
      });
      if (!word || word.index === undefined || seen.has(sentence)) { skipped.push(sentence); continue; }
      seen.add(sentence);
      items.push({ front: sentence.slice(0, word.index) + '_____' + sentence.slice(word.index + word[0].length), back: word[0] });
    }
  }
  return { items, skipped };
}
