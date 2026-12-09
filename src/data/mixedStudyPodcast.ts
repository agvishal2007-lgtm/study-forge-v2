import { buildStudyLecture, type StudyLectureChapter, type StudyPodcastTurn } from './studyLecture.ts';
import { safeReadingSource, savedDeckStudySource, savedQuizStudySource } from './readingCards.ts';
import { citationSourceUrl } from './sourcePassage.ts';

type PodcastInput = { id: string; title: string; body: string; sourcePath: string;
  resolveTimestamp?: (sourceStart: number) => { href: string; label: string } | null };
type PassageSpan = { input: PodcastInput; start: number; end: number; at: number };

export const MAX_MIXED_SOURCES = 10;

function sourceLinkResolver(map: readonly PassageSpan[], base: string) {
  return (offset: number, quote: string): { href: string; label: string } | null => {
    const span = map.find(item => item.start <= offset && offset + quote.length <= item.end);
    if (!span) return null;
    const relative = span.at + offset - span.start;
    if (span.input.body.slice(relative, relative + quote.length) !== quote || !span.input.sourcePath) return null;
    const web = safeReadingSource(span.input.sourcePath);
    if (web) return { href: web, label: 'Open original web page' };
    const timed = span.input.resolveTimestamp?.(relative);
    const original = new URL(base);
    original.hash = span.input.sourcePath;
    if (savedDeckStudySource(span.input.sourcePath) || savedQuizStudySource(span.input.sourcePath)) return { href:original.href, label:'Open original study set' };
    const href = citationSourceUrl(timed?.href ?? original.href, relative, quote);
    return href ? { href, label: timed?.label ?? 'Open highlighted passage' } : null;
  };
}

/** The question viewer can check more text from each source than a short podcast can fit. */
export function buildStudyQuestionSources(sources: readonly PodcastInput[], base: string) {
  const chapters: StudyLectureChapter[] = [];
  const map: PassageSpan[] = [];
  let position = 0;
  let truncated = false;
  for (const input of sources.slice(0, MAX_MIXED_SOURCES)) {
    const limit = 16000;
    const lastCode = input.body.charCodeAt(limit - 1);
    const last = input.body.length <= limit ? input.body.length : lastCode >= 0xd800 && lastCode <= 0xdbff ? limit - 1 : limit;
    const read = buildStudyLecture(input.body.slice(0, last));
    truncated ||= input.body.length > last || read.truncated;
    for (const chapter of read.chapters) {
      const start = position;
      const end = start + chapter.source.length;
      position = end + 1;
      map.push({ input, start, end, at: chapter.sourceStart });
      chapters.push({ ...chapter, id: input.id + ':' + chapter.id,
        title: input.title, sourceStart: start, sourceEnd: end });
    }
  }
  return { chapters, active: -1, truncated, resolveCitation: sourceLinkResolver(map, base) };
}

export function buildMixedStudyPodcast(sources: readonly PodcastInput[], base: string) {
  const chapters: StudyLectureChapter[] = [];
  const turns: StudyPodcastTurn[] = [{ speaker:'host', text:'This study podcast brings together short passages from your selected materials.' }];
  const map: PassageSpan[] = [];
  const missing: string[] = [];
  let position = 0;
  for (const input of sources.slice(0, MAX_MIXED_SOURCES)) {
    const text = input.body.slice(0, 60_000);
    const title = input.title.replace(/\s+/gu, ' ').trim().slice(0, 72) || 'Untitled material';
    const pair = /^(Q: [^\r\n]+\nA: [^\r\n]+)/u.exec(text)?.[1];
    let picked: { text: string; at: number } | undefined =
      pair && pair.length <= 290 ? { text:pair, at:0 } : undefined;
    for (const line of picked ? [] : text.matchAll(/[^\r\n]+/gu)) {
      if (/^\s*#{1,6}\s/u.test(line[0])) continue;
      for (const sentence of line[0].matchAll(/\S.*?(?:[.!?](?=\s|$)|$)/gu)) {
        const quote = sentence[0].trimEnd();
        if (quote.length >= 12 && quote.length <= 290 && /[\p{L}\p{N}]/u.test(quote)) {
          picked = { text: quote, at: line.index + sentence.index };
          break;
        }
      }
      if (picked) break;
    }
    if (!picked) { missing.push(`${title}: no short readable passage. Try a shorter excerpt from the original.`); continue; }
    const start = position;
    const end = start + picked.text.length;
    position = end + 1;
    map.push({ input, start, end, at: picked.at });
    chapters.push({ id: input.id, source: picked.text, title, sourceStart: start, sourceEnd: end,
      guideQuestion: '', practicePrompt: '', examples: [], script: picked.text });
    turns.push({ speaker:'host', text: `From ${title}:` }, { speaker:'reader', text: picked.text });
  }
  return { chapters, turns, missing, truncated: true, resolveCitation: sourceLinkResolver(map, base) };
}
