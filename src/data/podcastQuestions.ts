import type { StudyLectureChapter } from './studyLecture';

export type PodcastExcerpt = {
  chapter: number;
  title: string;
  text: string;
  sourceStart: number;
  sourceEnd: number;
};

export const questionWords = new Set(
  'a an about according am are as at be been being by can could did do does for from had has have how i in is it me my of on or should so tell than that the their them there these they this those to was were what when where which who why will with would you your explain please mean means happen happens'
    .split(' '),
);

export function terms(text: string) {
  return text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

export function basicInflection(word: string) {
  // Match simple English plural/third-person forms without a general stemmer or synonyms.
  if (/^[a-z]{2,}[^aeiou]ies$/u.test(word)) return word.slice(0, -3) + 'y';
  if (/^[a-z]{2,}(?:ss|sh|ch|x|zz)es$/u.test(word)) return word.slice(0, -2);
  if (/^[a-z]{3,}s$/u.test(word) && !/(?:ss|us|is)$/u.test(word)) return word.slice(0, -1);
  return word;
}

/**
 * This is a text lookup, not an answer generator. Match the question's distinct content words
 * inside an intact source sentence or neighboring pair, with no guessing about synonyms.
 */
export function findPodcastExcerpts(chapters: readonly StudyLectureChapter[], question: string, active: number, includePartial = false): PodcastExcerpt[] {
  const asked = [...new Set(terms(question).filter(word => !questionWords.has(word)).map(basicInflection))];
  if (asked.length === 0) return [];
  const found: Array<PodcastExcerpt & { size: number; score: number }> = [];
  for (const [chapter, part] of chapters.entries()) {
    const lines = [...part.source.matchAll(/[^\r\n]+/gu)];
    for (const line of lines) {
      // Headings are citation labels, not answers; avoid matching a query on a title alone.
      if (/^\s*#{1,6}\s/u.test(line[0]) || (line.index === 0 && line[0].trim() === part.title)) continue;
      const phrases = [...line[0].matchAll(/\S[\s\S]*?(?:[.!?][”"’')\]]*(?=\s|$)|$)/gu)];
      for (const [index, phrase] of phrases.entries()) {
        const start = phrase.index;
        let end = start + phrase[0].trimEnd().length;
        let quote = line[0].slice(start, end);
        const matches = (sample: string) => {
          const words = new Set(terms(sample).map(basicInflection));
          return asked.every(word => words.has(word));
        };
        // An adjacent pair allows "term. It does X." without composing or joining distant facts.
        const following = phrases[index + 1];
        if (!matches(quote) && following && !matches(following[0])) {
          end = following.index + following[0].trimEnd().length;
          quote = line[0].slice(start, end);
        }
        const words = new Set(terms(quote).map(basicInflection));
        const score = asked.filter(word => words.has(word)).length;
        if (quote.length > 480 || score < (includePartial ? Math.max(1, Math.ceil(asked.length / 3)) : asked.length) || !/[\p{L}\p{N}]/u.test(quote)) continue;
        const sourceStart = part.sourceStart + line.index + start;
        found.push({ chapter, title: part.title, text: quote, sourceStart,
          sourceEnd: part.sourceStart + line.index + end, size: quote.length, score });
      }
    }
  }
  found.sort((a, b) => b.score - a.score || Number(b.chapter === active) - Number(a.chapter === active) ||
    a.size - b.size || a.sourceStart - b.sourceStart);
  const used = new Set<string>();
  return found.filter(excerpt => {
    if (used.has(excerpt.text)) return false;
    used.add(excerpt.text);
    return true;
  }).slice(0, includePartial ? 6 : 3).map(({ size: _size, score: _score, ...excerpt }) => excerpt);
}
