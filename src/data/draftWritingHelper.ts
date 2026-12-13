import { MAX_RUBRIC_DRAFT } from './rubricDraftReview.ts';

const WORD = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;
const sentenceCap = 5;
const CITATION_CUE = /\([^()\n]{0,90}\b(?:1[5-9]\d{2}|20\d{2}|n\.d\.)[a-z]?\b[^()\n]{0,30}\)|\[\d+(?:\s*[-,–]\s*\d+)*\]|https?:\/\/|\bdoi\s*:/iu;
const STRONG_CLAIM = /\b(?:always|never|unquestionably|guarantees?|proves?|all studies|everyone|no one)\b/iu;
const SUPPORT_CUE = /\b\d+(?:[.,]\d+)?\s*(?:%|percent(?:age points)?\b)|\b(?:stud(?:y|ies)|research|surveys?|statistics|reports?|evidence)\s+(?:shows?|demonstrates?|proves?|finds?|found|suggests?|indicates?)\b/iu;
const STOCK_PHRASE = /\b(?:a significant impact|in today['’]s (?:world|society)|plays? (?:a|an) (?:key|important|crucial|vital) role|a wide range of factors|various factors|it is important to note that)\b/iu;
const FUZZY_OPENING = /^(?:this|that|it)\s+(?:shows?|proves?|indicates?|explains?|suggests?|demonstrates?|is|was|can|means)\b/iu;

export type DraftTipKind = 'clarity' | 'support' | 'structure' | 'punctuation' | 'grammar' | 'flow' | 'repetition';
type DraftSpan = { start: number; end: number };
type SeenSentence = DraftSpan & { paragraph: number; words: string[] };
type LocalRule = { kind: 'punctuation' | 'grammar'; pattern: RegExp; title: string; question: string; example?: string };

const SURFACE_RULES: LocalRule[] = [
  { kind: 'punctuation', pattern: /[ \t]+[,;!?](?![!?])/gu, title: 'Check the space before this mark',
    question: 'In ordinary prose, a comma, semicolon, question mark, or exclamation point usually touches the word before it.',
    example: '“The result , however” → “The result, however”' },
  { kind: 'punctuation', pattern: /[,;]{2,}/gu, title: 'Check these repeated punctuation marks',
    question: 'If this is prose, one comma or semicolon is usually enough. Keep the marks if you’re reproducing something exactly.' },
  { kind: 'grammar', pattern: /\b(?:could|would|should|might|must)\s+of\b/giu, title: 'Check this verb form',
    question: 'In standard written English, pair this verb with “have”, not “of”.',
    example: '“I could of checked” → “I could have checked”' },
  { kind: 'grammar', pattern: /\b(?:I\s+(?:is|are)|(?:you|we|they)\s+is|(?:he|she|it)\s+are)\b/giu, title: 'Check subject–verb agreement',
    question: 'Read the subject and verb together. Pick the form of “be” that agrees with that subject and the time you mean.',
    example: '“She are ready” → “She is ready”' },
  { kind: 'grammar', pattern: /\b(the|an?|of|to|and)\s+\1\b/giu, title: 'Check this doubled word',
    question: 'If the word was repeated by accident, remove the extra one. Leave quoted wording and purposeful emphasis alone.' },
];
const SIGNIFICANT = /^(?:not|no|never|none|all|only|some|few|many|can|cannot|could|must|may|might|should|without|before|after|always|sometimes)$/u;
const WORD_WITH_NUMBER = /\p{N}/u;

export type DraftTip = { kind: DraftTipKind; paragraph: number; start: number; end: number; title: string; question: string; example?: string; compare?: DraftSpan };
export type DraftWritingReport = { words: number; paragraphs: number; tips: DraftTip[] };

function sentenceParts(text: string): Iterable<{ segment: string; index: number }> {
  if (typeof Intl.Segmenter === 'function') return new Intl.Segmenter('en', { granularity: 'sentence' }).segment(text);
  return Array.from(text.matchAll(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/gu), match => ({ segment: match[0], index: match.index }));
}

function similarSentence(first: string[], second: string[]) {
  // Short changes such as “not”, a new number, or a narrower claim can change meaning.
  const keyFacts = (words: string[]) => words.filter(word => SIGNIFICANT.test(word) || WORD_WITH_NUMBER.test(word)).join(' ');
  if (keyFacts(first) !== keyFacts(second)) return false;
  if (Math.abs(first.length - second.length) > 2) return false;
  const left = new Set(first), right = new Set(second);
  if (left.size < 9 || right.size < 9) return false;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared++;
  return shared / (left.size + right.size - shared) >= .86;
}

/** Text-pattern prompts only. No authorship, source verification, grading, or generated replacement prose. */
export function reviewDraftWriting(draft: string): DraftWritingReport {
  if (!draft.trim()) throw new Error('Paste a draft before asking for writing suggestions.');
  if (draft.length > MAX_RUBRIC_DRAFT) throw new Error('Review a section at a time if the draft exceeds 100,000 characters.');
  const tips: DraftTip[] = [], counts: Record<DraftTipKind, number> =
    { clarity: 0, support: 0, structure: 0, punctuation: 0, grammar: 0, flow: 0, repetition: 0 };
  const earlierExact = new Map<string, SeenSentence>();
  const recent: SeenSentence[] = [];
  const blocks = Array.from(draft.matchAll(/\S[\s\S]*?(?=\r?\n[^\S\r\n]*\r?\n|$)/gu));
  const add = (kind: DraftTipKind, paragraph: number, start: number, end: number, title: string, question: string, extra?: { example?: string; compare?: DraftSpan }) => {
    if (start >= end || counts[kind] >= sentenceCap) return;
    counts[kind]++;
    tips.push({ kind, paragraph, start, end, title, question, ...extra });
  };
  for (const [index, block] of blocks.entries()) {
    const raw = block[0];
    const paragraph = index + 1;
    const start = block.index;
    const hasVisibleSourceCue = CITATION_CUE.test(raw);
    // Do not offer mechanical changes inside a directly quoted passage.
    const quotations = Array.from(raw.matchAll(/“[^“”]*”|"[^"\n]*"/gu));
    for (const rule of SURFACE_RULES) {
      let quoteIndex = 0;
      for (const match of raw.matchAll(rule.pattern)) {
        if (counts[rule.kind] >= sentenceCap) break;
        const offset = match.index;
        while (quoteIndex < quotations.length && quotations[quoteIndex].index + quotations[quoteIndex][0].length <= offset) quoteIndex++;
        if (quoteIndex < quotations.length && quotations[quoteIndex].index <= offset) continue;
        const context = rule.kind === 'punctuation';
        add(rule.kind, paragraph, start + (context ? Math.max(0, offset - 12) : offset),
          start + Math.min(raw.length, offset + match[0].length + (context ? 16 : 0)),
          rule.title, rule.question, rule.example ? { example: rule.example } : undefined);
      }
    }
    let lastOpening = '', openingRun = 0, shortRun = 0;

    if ((raw.match(WORD)?.length ?? 0) >= 180) {
      add('structure', paragraph, start, start + raw.length, 'Check the focus of this long paragraph',
        'What is the one point this paragraph needs to make? If the topic shifts, consider starting a new paragraph there.');
    }
    for (const part of sentenceParts(raw)) {
      const sentence = part.segment.trim();
      if (!sentence) continue;
      const offset = start + part.index + (part.segment.length - part.segment.trimStart().length);
      const end = offset + sentence.length;
      const words = sentence.toLocaleLowerCase('en-US').match(WORD) ?? [];
      const entry: SeenSentence = { start: offset, end, paragraph, words };
      const opening = words.length > 5 ? words.slice(0, 2).join(' ') : '';
      openingRun = opening && opening === lastOpening ? openingRun + 1 : 1;
      lastOpening = opening;
      shortRun = words.length >= 2 && words.length <= 8 ? shortRun + 1 : 0;
      if (opening && openingRun === 3) {
        add('flow', paragraph, offset, end, 'Try varying these sentence openings',
          'Several sentences here start the same way. Keep the pattern if it builds emphasis. Otherwise try starting one with its result, contrast, or example.');
      } else if (shortRun === 4) {
        add('flow', paragraph, offset, end, 'Listen to the rhythm of these short sentences',
          'Read this passage aloud. If the sentences feel disconnected, show how the ideas relate, for example by naming a cause, contrast, or result.');
      }
      if (counts.repetition < sentenceCap && words.length >= 7) {
        const exactKey = words.join(' ');
        const exact = earlierExact.get(exactKey);
        const alike = !exact && words.length >= 10 ? recent.find(previous => previous.words.length >= 10 &&
          paragraph - previous.paragraph <= 2 && similarSentence(previous.words, words)) : undefined;
        const previous = exact || alike;
        if (previous) {
          add('repetition', paragraph, offset, end, exact ? 'This sentence repeats earlier wording' : 'These two sentences may overlap',
            'Does the second sentence add emphasis, a qualification, or new evidence? Keep it if it does. If not, consider cutting it or keeping only the detail that adds something.',
            { compare: { start: previous.start, end: previous.end } });
        }
        if (!exact) earlierExact.set(exactKey, entry);
        recent.unshift(entry);
        if (recent.length > 8) recent.pop();
      }

      if ((sentence.match(WORD)?.length ?? 0) >= 34) {
        add('clarity', paragraph, offset, end, 'Reread this long sentence',
          'Where does the main idea end and the explanation begin? If the reader has to hold several ideas at once, consider splitting it there.');
      } else if (FUZZY_OPENING.test(sentence)) {
        add('clarity', paragraph, offset, end, 'Make the reference clear',
          'What does the opening word refer to? If more than one thing fits, name the specific result, idea, or example.');
      } else if (STOCK_PHRASE.test(sentence)) {
        add('clarity', paragraph, offset, end, 'Make this claim specific',
          'Who or what changed, and what happened? One concrete example from your work says more than a phrase that could open any essay.');
      }
      if (SUPPORT_CUE.test(sentence) && !hasVisibleSourceCue) {
        add('support', paragraph, offset, end, 'Check the source for this claim',
          'Is this your own result or a claim from a source? If it comes from a source, check the figure or wording against the original and cite it where the reader can find it. A citation may already appear elsewhere.');
      } else if (STRONG_CLAIM.test(sentence)) {
        add('support', paragraph, offset, end, 'Check the strength of this claim',
          'Does the evidence support this wording without exception? If not, say who or what the claim applies to, or explain the limits.');
      }
    }
  }
  tips.sort((a, b) => a.start - b.start || a.end - b.end);
  return { words: draft.match(WORD)?.length ?? 0, paragraphs: blocks.length, tips };
}
