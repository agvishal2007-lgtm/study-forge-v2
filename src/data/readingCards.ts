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
  return typeof value === 'string' && /^\/notes\/[a-zA-Z0-9_-]{1,180}$/u.exec(value)?.[0] === value ? value : '';
}

export function savedFileSource(value: unknown): string {
  return typeof value === 'string' && /^\/files\/[a-zA-Z0-9_-]{1,180}$/u.exec(value)?.[0] === value ? value : '';
}
const sourceIdPattern = /^[a-zA-Z0-9_-]{1,180}$/u;
const MAX_RECORDING_MS = 7 * 24 * 60 * 60 * 1000;

export function recordingSourceTime(value: unknown): number | null {
  if (typeof value === 'string' && /^(?:0|[1-9][0-9]{0,8})$/u.exec(value)?.[0] !== value) return null;
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const ms = Number(value);
  return Number.isSafeInteger(ms) && ms >= 0 && ms <= MAX_RECORDING_MS ? ms : null;
}

export function lectureSectionSource(materialId: unknown, sectionId: unknown, timeMs: unknown): `/files/${string}` | '' {
  const atMs = recordingSourceTime(timeMs);
  return typeof materialId === 'string' && sourceIdPattern.exec(materialId)?.[0] === materialId && typeof sectionId === 'string' && sourceIdPattern.exec(sectionId)?.[0] === sectionId && atMs !== null
    ? `/files/${materialId}?atMs=${atMs}&section=${sectionId}` : '';
}

export function savedLectureSectionSource(value: unknown): string {
  // Only the generated same-app route is accepted, never arbitrary query parameters,
  // external/encoded destinations, duplicate keys, human-readable heading text, or fragments.
  if (typeof value !== 'string') return '';
  const parts = /^\/files\/([a-zA-Z0-9_-]{1,180})\?atMs=([0-9]{1,9})&section=([a-zA-Z0-9_-]{1,180})$/u.exec(value);
  if (!parts || parts[0] !== value) return '';
  return lectureSectionSource(parts[1], parts[3], parts[2]);
}

/** Only the literal transcript opening action is valid; arbitrary query keys are not. */
export function savedTranscriptSource(value: unknown): string {
  return typeof value === 'string' && /^\/files\/[a-zA-Z0-9_-]{1,180}\?transcript=show$/u.exec(value)?.[0] === value ? value : '';
}

export function savedDeckStudySource(value: unknown): string {
  return typeof value === 'string' && /^\/cards\/(?!import$|review$)[a-zA-Z0-9_-]{1,180}$/u.exec(value)?.[0] === value ? value : '';
}

export function savedQuizStudySource(value: unknown): string {
  return typeof value === 'string' && /^\/practice\/(?!session$)[a-zA-Z0-9_-]{1,180}$/u.exec(value)?.[0] === value ? value : '';
}

export function savedStudySourceLabel(source: string): string {
  return savedLectureSectionSource(source) ? 'Open source lecture section' : savedTranscriptSource(source) ? 'Open source transcript' : savedNoteSource(source) ? 'Open source note' : savedDeckStudySource(source) ? 'Open source deck' : savedQuizStudySource(source) ? 'Open source practice set' : 'Open source file';
}

export const savedStudySource = (value: unknown): string => savedNoteSource(value) || savedFileSource(value) || savedLectureSectionSource(value) || savedTranscriptSource(value) || savedDeckStudySource(value) || savedQuizStudySource(value);
export const studySource = (value: unknown): string => savedStudySource(value) || safeReadingSource(value);

const stop = new Set(['according', 'another', 'because', 'between', 'different', 'following', 'including', 'sometimes', 'therefore', 'through', 'without', 'whatever']);

/**
 * Everyday words that tell a student nothing when they're the one hidden: "water _____ the cell".
 * A sentence hides the last word that isn't one of these, which is nearly always the subject's own.
 */
const everyday = new Set(`across actually almost already always anyone anything around become becomes before begins behind better
  bigger bottom brings called causes center certain change changed changes chapter common comes complete completely contains
  during either enough enters entire especially every everyone everything example examples exactly finally follows further generally
  getting greater happen happens higher however important increase increases inside instead itself keeps larger largely later
  leaves leaving little longer lowest making mainly matter matters members middle moment moving mostly myself nearly needed
  neither nothing number numbers occurs office often onto opposite others outside overall people perhaps person places
  possible probably produce produces quickly rather reading really reason reasons receive remain remains remember requires
  result results second section several should similar simple simply single slowly smaller someone something somewhere still
  stronger thing things though thought together toward towards trying turning turns typically under understand unless until
  usually various weaker whether within would yourself`.split(/\s+/));

/** "Term: definition" (or a spaced dash or equals sign) with a term of one to four words. */
function glossaryEntry(line: string): [string, string, string] | null {
  const match = /^(?:(?:[-*•]|\d+[.)])\s+)?(\p{L}[\p{L}\p{M}’'-]*(?:[ \t]+\p{L}[\p{L}\p{M}’'-]*){0,3})(?::|[ \t]+[-–—=])[ \t]+(.{2,396})$/u.exec(line.replace(/\*\*/g, ''));
  return match && /\p{L}{2}/u.test(match[2]) ? [match[0], match[1], match[2]] : null;
}

/** After one of these comes a verb: "controls what _____". */
const beforeVerb = /(?:^|\s)(?:what|which|that|who|can|could|may|might|must|not|should|will)\s$/iu;

/** A reading draft never asks a model for a fact. Answers are copied from the selection. */
export function parseReadingCards(raw: string): PasteResult<PastedCard> {
  const text = raw.slice(0, READING_MAX).trim();
  if (/^\s*(#{1,6}\s|q(?:uestion)?\s*:)|\{\{/im.test(text)) return parseOutlineCards(text);
  const items: PastedCard[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/).map((one) => one.trim());
  // A glossary is two or more "Term: definition" lines in a row. Inside one, any
  // definition counts; on its own, a line needs an article ("Term: A ...").
  const shaped = lines.map(glossaryEntry);
  for (const [index, line] of lines.entries()) {
    if (!line) continue;
    // A short term followed by a definition should test the term, not hide
    // an incidental word in the definition. Keep the original answer verbatim.
    const entry = shaped[index];
    const inGlossary = !!entry && (!!shaped[index - 1] || !!shaped[index + 1]);
    // "Term = meaning" is always meant as a pair. So is one "Term: meaning" line with a few words
    // after a short term, as long as the rest isn't a full sentence of its own.
    const isPair = !!entry && (/^\S+(?:[ \t]+\S+){0,3}[ \t]+=[ \t]/u.test(line.replace(/^(?:[-*•]|\d+[.)])\s+/, ''))
      || (entry[2].split(/\s+/).length >= 3 && entry[1].split(/\s+/).length <= 3 && !/[.!?]\s+\S/u.test(entry[2]) && /^[^:]+:\s/u.test(line)));
    const definition = entry && (inGlossary || isPair || /^(?:a|an|the)\s/iu.test(entry[2])) ? entry : null;
    if (definition) {
      const [, term, answer] = definition;
      if (/^(?:note|tip|summary|example|warning|assignment|agenda|reminder|room|place|time|date|due|meeting|class|lecture|exam|quiz|homework|week|page|pages|chapter|professor|teacher|email|office hours|(?:mon|tues|wednes|thurs|fri|satur|sun)day)$/iu.test(term)) { skipped.push(line); continue; }
      if (items.length >= 24 || seen.has(line)) { skipped.push(line); continue; }
      seen.add(line);
      items.push({ front: term, back: answer });
      continue;
    }
    // List marks and bold marks belong to the note, not to the card.
    for (const sentence of line.replace(/^(?:[-*•]|\d+[.)])\s+/, '').replace(/\*\*/g, '').split(/(?<=[.!?])\s+/)) {
      if (items.length >= 24 || sentence.length < 26 || sentence.length > 400) { skipped.push(sentence); continue; }
      const words = [...sentence.matchAll(/\p{L}{6,}/gu)];
      const word = [...words].reverse().find((entry) => {
        const key = entry[0].toLowerCase();
        return !stop.has(key) && !everyday.has(key) && !beforeVerb.test(sentence.slice(0, entry.index)) && words.filter((other) => other[0].toLowerCase() === key).length === 1;
      });
      if (!word || word.index === undefined || seen.has(sentence)) { skipped.push(sentence); continue; }
      seen.add(sentence);
      items.push({ front: sentence.slice(0, word.index) + '_____' + sentence.slice(word.index + word[0].length), back: word[0] });
    }
  }
  return { items, skipped };
}
