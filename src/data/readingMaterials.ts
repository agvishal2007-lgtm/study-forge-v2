import { parseReadingCards, READING_MAX, safeReadingSource } from './readingCards.ts';
import type { PasteResult } from './pasteRules';
import type { PracticeQuestion } from './types';

export type StudyLine = { heading?: string; text: string };
export type ReadingQuizQuestion = Pick<PracticeQuestion, 'kind' | 'prompt' | 'accepted' | 'modelAnswer'>;
const NOTE_MAX = 24;

/** A source can be a safe link, or a plain book/chapter/file name for offline readings. */
export function readingReference(link: string, label: string): string {
  // An entered but invalid link must be corrected, not silently replaced.
  return link.trim() ? safeReadingSource(link) : label.trim().slice(0, 180).replace(/\s+/g, ' ');
}

/** Extract, don't paraphrase: preserve headings and keep only verbatim excerpts. */
export function draftStudyNote(raw: string): PasteResult<StudyLine> {
  const items: StudyLine[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  // Do not turn a sentence cut off by the text limit into a purported quote.
  const bounded = raw.length <= READING_MAX ? raw : raw.slice(0, raw.lastIndexOf('\n', READING_MAX) + 1);
  let heading = '';
  let writtenHeading = '';
  let count = 0;
  // A source may have a heading-only slide or a note with a standalone heading.
  // Preserve it as an excerpt; don't silently discard the only words on the slide.
  const flushStandaloneHeading = () => {
    if (!heading || heading === writtenHeading || seen.has(heading) || heading.length > 420 || count >= NOTE_MAX) return;
    items.push({ text: heading });
    seen.add(heading);
    count++;
  };
  for (const rawLine of bounded.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const title = line.match(/^#{1,6}\s+(.+)$/)?.[1];
    if (title) { flushStandaloneHeading(); heading = title.trim(); continue; }
    const cleaned = line.replace(/^(?:[-•*]|\d+[.)])\s+/, '');
    for (const sentence of cleaned.split(/(?<=[.!?])\s+/)) {
      if (sentence.length < 12 || sentence.length > 420 || seen.has(sentence) || count === NOTE_MAX) {
        if (skipped.length < 20) skipped.push(sentence);
        continue;
      }
      items.push({ heading: heading && heading !== writtenHeading ? heading : undefined, text: sentence });
      writtenHeading = heading;
      count++;
      seen.add(sentence);
    }
  }
  flushStandaloneHeading();
  if (raw.length > READING_MAX) skipped.push('Part of this reading exceeds the text limit; paste a shorter passage to include it.');
  return { items, skipped };
}

export function writeStudyNote(lines: StudyLine[], source: string): string {
  return ['Reading source: ' + source, '## Study excerpts', ...lines.flatMap((line) => [...(line.heading ? ['### ' + line.heading] : []), '- ' + line.text])].join('\n');
}

/** No made-up options or grading. The answer is drawn from the provided passage. */
export function draftReadingQuiz(raw: string): PasteResult<ReadingQuizQuestion> {
  const bounded = raw.length <= READING_MAX ? raw : raw.slice(0, raw.lastIndexOf('\n', READING_MAX) + 1);
  const found = parseReadingCards(bounded);
  const items: ReadingQuizQuestion[] = [];
  const skipped = found.skipped.slice(0, 20);
  const used = new Set<string>();
  for (const row of found.items.slice(0, 24)) {
    if (used.has(row.front)) continue;
    used.add(row.front);
    // Longer suggested answers remain self-checked. Single terms can use exact matching.
    const blank = row.front.includes('_____');
    const exact = /^\p{L}[\p{L}\p{M}-]*$/u.test(row.back);
    items.push({
      kind: blank ? 'blank' : 'short',
      prompt: blank || row.front.endsWith('?') ? row.front : `What does the reading say about “${row.front}”?`,
      modelAnswer: row.back,
      accepted: exact ? [row.back] : [],
    });
  }
  if (found.items.length > 24) skipped.push('Only the first 24 questions are included.');
  if (raw.length > READING_MAX) skipped.push('Part of this reading exceeds the text limit; paste a shorter passage to include it.');
  return { items, skipped };
}
