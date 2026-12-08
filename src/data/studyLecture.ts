/**
 * Turns the student's own material into an organized, listenable study lesson. The lesson
 * reads contiguous source passages, then adds teaching questions, not generated subject facts.
 */
const MAX_SOURCE = 60_000;
const MAX_CHAPTERS = 24;
const MAX_PASSAGE = 1_950;
const MAX_EXAMPLE_SAMPLE = 240;
const MAX_SPOKEN_TITLE = 110;

export interface StudyLectureChapter {
  id: string;
  title: string;
  source: string;
  /** UTF-16 offsets in the supplied source, so the preview can identify the actual passage. */
  sourceStart: number;
  sourceEnd: number;
  guideQuestion: string;
  practicePrompt: string;
  /** Intact sentences or short paragraphs that the source itself presents as examples. */
  examples: string[];
  script: string;
}

export interface StudyLecture {
  chapters: StudyLectureChapter[];
  script: string;
  sourceLength: number;
  /** How much of the input, measured as a source prefix, this lesson covers. */
  includedLength: number;
  truncated: boolean;
  notice?: string;
}

type Section = { from: number; to: number; heading?: string };

const explicitHeading = /^(?:[ \t]{0,3}#{1,6}[ \t]+([^\r\n]+)|[ \t]*((?:chapter|lecture|unit|module|week|part|section)[ \t]+(?:\d{1,3}|[ivxlcdm]{1,8})[.:—–-][ \t]+[^\r\n]+))\r?$/gimu;
const hasStudyText = (text: string) => /[\p{L}\p{N}]/u.test(text);
const spokenText = (text: string) => text
  .replace(/^\s{0,3}#{1,6}[ \t]+/gmu, '')
  .replace(/^[ \t]*(?:[-*•][ \t]+|>[ \t]?)/gmu, '')
  .replace(/\*\*([^*\n]+)\*\*/gu, '$1')
  .replace(/\r\n/gu, '\n')
  .trim();

export type StudyPodcastTurn = { speaker: 'host' | 'reader'; text: string };

/** Original prompts alternate with attributed material, not invented dialogue about the subject. */
export function studyPodcastTurns(chapter: StudyLectureChapter): StudyPodcastTurn[] {
  return [
    { speaker: 'host', text: `Let's work through ${chapter.title}. ${chapter.guideQuestion}` },
    { speaker: 'reader', text: `Here's the relevant passage from your material. ${spokenText(chapter.source)}` },
    { speaker: 'host', text: chapter.practicePrompt },
    { speaker: 'reader', text: 'Check your answer against the passage. If a detail wasn’t in the material, make a note to verify it rather than guessing.' },
  ];
}

const safeEnd = (source: string, limit: number) =>
  /[\uD800-\uDBFF]/u.test(source[limit - 1] ?? '') && /[\uDC00-\uDFFF]/u.test(source[limit] ?? '') ? limit - 1 : limit;

// Keep source order. A plain transcript without headings becomes one section, split at
// paragraph or sentence boundaries below. Long heading-like text is retained as body text.
function sectionsOf(input: string): Section[] {
  const headings = [...input.matchAll(explicitHeading)].flatMap((match) => {
    const label = (match[1] ?? match[2] ?? '').replace(/[ \t]+#+[ \t]*$/u, '').trim();
    return label.length > 0 && label.length <= MAX_SPOKEN_TITLE ? [{ from: match.index, label }] : [];
  });
  if (headings.length === 0) return [{ from: 0, to: input.length }];
  const sections: Section[] = [];
  if (headings[0].from > 0) sections.push({ from: 0, to: headings[0].from });
  headings.forEach((item, index) => sections.push({
    from: item.from, to: headings[index + 1]?.from ?? input.length, heading: item.label,
  }));
  return sections;
}

function nextBoundary(text: string, from: number, to: number): number {
  if (to - from <= MAX_PASSAGE) return to;
  const max = safeEnd(text, from + MAX_PASSAGE);
  const sample = text.slice(from, max);
  const preferred = MAX_PASSAGE / 3;
  for (const boundary of [/\r?\n[ \t]*\r?\n/gu, /[.!?][”"’')\]]{0,3}(?=\s|$)/gu, /\r?\n/gu, /\s+/gu]) {
    const matches = [...sample.matchAll(boundary)];
    const last = matches.at(-1);
    if (last && last.index + last[0].length >= preferred) return from + last.index + last[0].length;
  }
  return max;
}

const exampleCue = /^(?:[ \t]*(?:#{1,6}|[-*•])[ \t]+)?(?:worked example\b|example\b|for example\b|for instance\b|suppose\b|consider (?:this example|the following example)\b|to illustrate\b|e\.g\.,?)/iu;
function examplesFrom(source: string): string[] {
  const found: string[] = [];
  const chunks = [...source.matchAll(/[^\r\n]+(?:\r?\n(?![ \t]*\r?\n)[^\r\n]+)*/gu)];
  for (const [paragraphIndex, paragraph] of chunks.entries()) {
    const sentences = paragraph[0].split(/\r?\n|(?<=[.!?])\s+(?=[\p{Lu}\p{N}“"([])/gu);
    let offsetWithin = 0;
    for (let i = 0; i < sentences.length; i++) {
      const original = sentences[i].trim();
      const at = paragraph[0].indexOf(original, offsetWithin);
      if (at < 0) continue;
      offsetWithin = at + original.length;
      if (!exampleCue.test(original)) continue;
      const labelOnly = /^(?:[ \t]*(?:#{1,6}|[-*•])[ \t]+)?(?:worked )?example(?:[ \t]+\d{1,3})?[:.]?$/iu.test(original);
      let sample = original;
      if (labelOnly) {
        const nextSentence = sentences[i + 1]?.trim();
        const startsAt = paragraph.index + at;
        if (nextSentence) {
          const nextAt = paragraph[0].indexOf(nextSentence, offsetWithin);
          if (nextAt >= 0) sample = source.slice(startsAt, paragraph.index + nextAt + nextSentence.length);
        } else {
          const next = chunks[paragraphIndex + 1];
          const firstLine = next?.[0].split(/\r?\n/u)[0].trimEnd() ?? '';
          if (next && firstLine && !/^\s*#/u.test(firstLine) && !exampleCue.test(firstLine.trim())) {
            sample = source.slice(startsAt, next.index + firstLine.length);
          }
        }
      }
      if (!hasStudyText(sample) || (labelOnly && sample === original) || sample.length > MAX_EXAMPLE_SAMPLE || found.includes(sample)) continue;
      found.push(sample);
      if (found.length >= 2) return found;
    }
  }
  return found;
}

function questions(passage: string, examples: string[], ordinal: number): [string, string] {
  const pattern = passage.toLowerCase();
  if (examples.length || /\bexample\b/.test(pattern)) return [
    'What idea is the example meant to demonstrate? Listen for the setup, what happens, and what the source actually concludes.',
    'Pause. Retell the example in your own words. Then explain which detail connects it to the main idea and which details could change.',
  ];
  if (/\b(?:compared (?:to|with)|in contrast|whereas|versus|both.+but|unlike|on the other hand|difference between)\b/u.test(pattern)) return [
    'Which things are being compared, and on what basis? Listen for what stays the same and what changes.',
    'Pause. Give one similarity and one difference if the source supplies both. Say what evidence supports each part of your answer.',
  ];
  if (/\b(?:because|therefore|consequently|as a result|leads to|causes|depends on|prevents)\b/u.test(pattern)) return [
    'What reason or cause does this section give? Listen for the connection rather than just the two facts.',
    'Pause. Complete this in your own words: according to the source, this happens because of what? Identify one link the material does not explain.',
  ];
  if (/\b(?:first|step|stage)\b[\s\S]*\b(?:next|then|second|last|finally)\b/u.test(pattern)) return [
    'What changes between the starting point and the result? Listen for actions in the order the source gives them.',
    'Pause. Say the steps in order without looking. What would get lost if you switched two steps?',
  ];
  if (/\b(?:defined as|refers to|means|the term|by definition|is called)\b/u.test(pattern)) return [
    'What does the source mean by its key term? Listen for details that are necessary, not just familiar synonyms.',
    'Pause. Give your own definition, then check it against the source. Which word or condition would you need to keep to stay accurate?',
  ];
  if (/\b(?:only if|unless|at least|provided that|except|must not|cannot|does not apply)\b/u.test(pattern)) return [
    'When does the rule apply, and when would it stop applying? Listen for conditions or exceptions stated by the source.',
    'Pause. Describe one case that fits a stated condition and one that does not. If you created a case yourself, mark it as your own.',
  ];
  if (/\b(?:evidence|observed|survey|experiment|according to|demonstrates|results show|found that)\b/u.test(pattern)) return [
    'What claim is made, and what observation or evidence actually supports it? Listen for the difference.',
    'Pause. Say one claim and the evidence given for it. What more would you need to check before using it for a broader conclusion?',
  ];
  return ordinal % 2 === 0 ? [
    'What is the central point, and what detail makes it easier to explain? Listen for how the passage develops the point.',
    'Pause. Teach the main point to someone who has not read this. Support it with one detail given in the original.',
  ] : [
    'What question does this part help answer? Listen for the main point and the supporting details rather than trying to memorize the phrasing.',
    'Pause. Make one question about the passage, then answer it in your own words. Check the passage to see what you missed.',
  ];
}

export function buildStudyLecture(source: string): StudyLecture {
  const sourceLength = source.length;
  // A whitespace-only source should not be spoken as a lecture.
  const available = safeEnd(source, Math.min(sourceLength, MAX_SOURCE));
  const input = source.slice(0, available);
  const chapters: StudyLectureChapter[] = [];
  let includedLength = 0;
  for (const section of sectionsOf(input)) {
    let part = 0;
    for (let from = section.from; from < section.to; ) {
      if (chapters.length >= MAX_CHAPTERS) break;
      const to = nextBoundary(input, from, section.to);
      const passage = input.slice(from, to);
      includedLength = to;
      from = to;
      if (!hasStudyText(passage)) continue;

      const step = chapters.length + 1;
      const title = section.heading ? section.heading + (part ? ' (continued)' : '') : 'Source passage ' + step;
      const opensSection = section.heading && part === 0;
      part++;
      const examples = examplesFrom(passage);
      const [guideQuestion, practicePrompt] = questions(passage, examples, step);
      const exampleLesson = examples.length > 0
        ? 'Work through the example the source gives. Identify its setup, then what the source does or concludes. Do not fill in steps that were left out.'
        : '';
      const narratedPassage = opensSection && passage.includes('\n')
        ? passage.slice(passage.indexOf('\n') + 1) : passage;
      const chapterIntro = /^chapter[ \t]+\d+:/iu.test(title) ? title : 'Chapter ' + step + ': ' + title;
      const script = [
        chapterIntro + '.', guideQuestion, 'From your source:', spokenText(narratedPassage), exampleLesson, practicePrompt,
      ].filter(Boolean).join('\n\n');
      chapters.push({ id: 'chapter-' + step, title, source: passage, sourceStart: to - passage.length, sourceEnd: to,
        guideQuestion, practicePrompt, examples, script });
    }
    if (chapters.length >= MAX_CHAPTERS) break;
  }
  const truncated = /\S/u.test(source.slice(includedLength));
  const notice = chapters.length === 0 ? 'No readable text was supplied. Try a text excerpt or a saved transcript.'
    : truncated ? 'This lesson covers the first ' + includedLength.toLocaleString('en-US') + ' of ' + sourceLength.toLocaleString('en-US') +
      ' source characters. Paste the next section as a separate lesson to cover the remaining material.' : undefined;
  const script = chapters.length
    ? [
      'Guided study lecture. The explanations are passages from your source. Pause for the questions, and check the original if a detail is unclear.',
      ...chapters.map((chapter) => chapter.script),
      'To finish, connect two ideas from this lesson and point to a passage that supports each. ' +
        (truncated ? 'This does not cover the entire source. Continue with the next section before assuming you have reviewed everything.' : 'If a connection is your own inference, mark it as such.'),
    ].join('\n\n') : '';
  return { chapters, script, sourceLength, includedLength, truncated: chapters.length > 0 && truncated, notice };
}
