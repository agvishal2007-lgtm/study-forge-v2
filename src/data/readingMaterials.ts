import { parseReadingCards, READING_MAX, safeReadingSource } from './readingCards.ts';
import type { PasteResult } from './pasteRules';
import type { PracticeQuestion } from './types';

export type StudyLine = { heading?: string; text: string };
export type ReadingQuizQuestion = Pick<PracticeQuestion, 'kind' | 'prompt' | 'accepted' | 'modelAnswer'>;
const NOTE_MAX = 24;
export const STUDY_NOTE_MAX_CHARS = 120_000;
export const DETAILED_NOTE_MAX = 72;

export interface StudyNoteOptions {
  depth: 'compact' | 'detailed';
  focus?: string;
  existingNotes?: string;
}

const STOP_WORDS = new Set('a an and are as at be been being by for from had has have he her here him his i in into is it its me my of on or our she so than that the their them there these they this those to too us was we were what when where which who will with would you your'.split(' '));
const tokens = (value: string) => value.toLowerCase().match(/[\p{L}\p{M}\d]+/gu) ?? [];
const keyOf = (value: string) => tokens(value).join(' ');
const terms = (value: string) => new Set(tokens(value).filter(word => word.length > 1 && !STOP_WORDS.has(word)));
const caution = (value: string) => new Set(tokens(value).filter(word => /\d/u.test(word) || ['not', 'never', 'no', 'without', 'except', 'cannot', 'least', 'only'].includes(word)));

function makeCoverageCheck(raw: string) {
  const normalized = ' ' + keyOf(raw.slice(0, STUDY_NOTE_MAX_CHARS)) + ' ';
  const sections = raw.slice(0, STUDY_NOTE_MAX_CHARS).split(/\r?\n|(?<=[.!?;])\s+/u)
    .map(text => ({ words: terms(text), qualifiers: caution(text) })).filter(row => row.words.size > 0);
  const byTerm = new Map<string, number[]>();
  for (const [index, row] of sections.entries()) {
    for (const word of row.words) {
      const found = byTerm.get(word);
      if (found) found.push(index);
      else byTerm.set(word, [index]);
    }
  }
  return (text: string, key: string): boolean => {
    if (normalized.includes(' ' + key + ' ')) return true;
    const words = terms(text);
    if (words.size < 4) return false;
    const qualifiers = caution(text);
    const counts = new Map<number, number>();
    for (const word of words) {
      for (const index of byTerm.get(word) ?? []) counts.set(index, (counts.get(index) ?? 0) + 1);
    }
    for (const [index, count] of counts) {
      const row = sections[index];
      const sameQualifiers = row.qualifiers.size === qualifiers.size && [...qualifiers].every(word => row.qualifiers.has(word));
      if (sameQualifiers && count / words.size >= .84 && count / row.words.size >= .6) return true;
    }
    return false;
  };
}

type Excerpt = { text: string; order: number; score: number };
type ExcerptGroup = { heading?: string; items: Excerpt[] };

/** Pull literal excerpts from throughout a source; no model, factual paraphrase, or inferred grade. */
function draftDetailedNote(raw: string, options: StudyNoteOptions): PasteResult<StudyLine> {
  const notices: string[] = [];
  // Preserve whole lines where possible. The alternative handles an unpunctuated long transcript.
  const limit = STUDY_NOTE_MAX_CHARS;
  const endOfLine = raw.lastIndexOf('\n', limit);
  const endOfWord = raw.lastIndexOf(' ', limit);
  const end = raw.length <= limit ? raw.length : endOfLine > limit * .92 ? endOfLine
    : endOfWord > limit * .92 ? endOfWord : limit;
  const focus = terms((options.focus ?? '').slice(0, 160));
  const old = options.existingNotes?.trim();
  const coveredByNotes = old ? makeCoverageCheck(old) : undefined;
  const seen = new Set<string>();
  const groups: ExcerptGroup[] = [];
  let section: ExcerptGroup = { items: [] };
  let order = 0;
  let covered = 0;
  let candidates = 0;
  let standalone = '';
  const flush = () => {
    if (!section.items.length && standalone && !coveredByNotes) add(standalone, true);
    if (section.items.length) groups.push(section);
    section = { items: [] };
    standalone = '';
  };
  const add = (text: string, headingOnly = false) => {
    const key = keyOf(text);
    if (text.length < (headingOnly ? 2 : 8) || !key || seen.has(key)) return;
    seen.add(key);
    candidates++;
    if (coveredByNotes?.(text, key)) { covered++; return; }
    const words = terms(text);
    const hits = [...focus].filter(word => words.has(word)).length;
    const keyPhrase = /\b(?:means|refers to|defined|because|therefore|example|contrast|key|steps?|always|never)\b/iu.test(text);
    section.items.push({ text, order: order++, score: hits * 8 + (keyPhrase ? 2 : 0) + (text.length >= 28 && text.length <= 300 ? 1 : 0) });
  };
  for (const rawLine of raw.slice(0, end).split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line) continue;
    const heading = line.match(/^#{1,6}\s+(.+)$/u)?.[1]?.trim();
    if (heading) {
      flush();
      if (heading.length <= 280) {
        section.heading = heading;
        standalone = heading;
      } else add(heading);
      continue;
    }
    // Ordinary transcripts may not have headings. Use multiple groups so early lines cannot
    // consume the entire note, even when the speaker talked on a single topic for a long time.
    const cleaned = line.replace(/^(?:[-•*]|\d+[.)])\s+/, '');
    for (let sentence of cleaned.split(/(?<=[.!?])\s+/u)) {
      while (sentence.length > 600) {
        const whitespace = sentence.lastIndexOf(' ', 580);
        const split = whitespace > 200 ? whitespace : 580;
        add(sentence.slice(0, split).trim());
        if (!section.heading && section.items.length >= 8) flush();
        sentence = sentence.slice(split).trim();
      }
      add(sentence.trim());
      if (!section.heading && section.items.length >= 8) flush();
    }
    if (candidates >= 6_000) break;
  }
  flush();

  const cap = options.depth === 'compact' ? NOTE_MAX : DETAILED_NOTE_MAX;
  // Long named sections get the same coverage as transcripts without headings. Keep each
  // section's heading on its first selected excerpt, not on every chunk.
  const chunks = groups.flatMap((group, sectionKey) => Array.from({ length: Math.ceil(group.items.length / 8) }, (_, index) => ({
    sectionKey, heading: group.heading, items: group.items.slice(index * 8, (index + 1) * 8),
  })));
  const relevant = chunks.length <= cap ? chunks : Array.from({ length: cap }, (_, index) =>
    chunks[Math.floor(index * (chunks.length - 1) / (cap - 1))]);
  const queues = relevant.map(group => ({ heading: group.heading, sectionKey: group.sectionKey, selected: [] as Excerpt[],
    pending: group.items.slice().sort((a, b) => b.score - a.score || a.order - b.order) }));
  let count = 0;
  for (let progressed = true; progressed && count < cap;) {
    progressed = false;
    for (const group of queues) {
      const row = group.pending.shift();
      if (!row) continue;
      group.selected.push(row);
      progressed = true;
      if (++count === cap) break;
    }
  }
  const writtenSections = new Set<number>();
  const items = queues.flatMap(group => group.selected.sort((a, b) => a.order - b.order).map(({ text }) => {
    const first = !writtenSections.has(group.sectionKey);
    writtenSections.add(group.sectionKey);
    return { heading: first && group.heading !== text ? group.heading : undefined, text };
  }));
  if (covered) notices.push(`${covered} ${covered === 1 ? 'excerpt overlaps' : 'excerpts overlap'} closely with your existing notes and ${covered === 1 ? 'was' : 'were'} left out.`);
  if (candidates - covered > items.length) notices.push(`This preview selects up to ${cap} excerpts across the source, so it does not include every detail.`);
  if (raw.length > limit || candidates >= 6_000) notices.push(`The preview uses the first ${limit.toLocaleString('en-US')} characters or up to 6,000 excerpts. Use sections for text beyond that limit.`);
  if (old && old.length > limit) notices.push('Only the first part of your existing notes was compared.');
  return { items, skipped: notices };
}

/** A source can be a safe link, or a plain book/chapter/file name for offline readings. */
export function readingReference(link: string, label: string): string {
  // An entered but invalid link must be corrected, not silently replaced.
  return link.trim() ? safeReadingSource(link) : label.trim().slice(0, 180).replace(/\s+/g, ' ');
}

/** Extract, don't paraphrase: preserve headings and keep only verbatim excerpts. */
export function draftStudyNote(raw: string, options?: StudyNoteOptions): PasteResult<StudyLine> {
  if (options && (options.depth === 'detailed' || options.existingNotes?.trim() || options.focus?.trim())) return draftDetailedNote(raw, options);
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
