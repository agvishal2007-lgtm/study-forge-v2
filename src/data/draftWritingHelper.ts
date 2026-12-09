import { MAX_RUBRIC_DRAFT } from './rubricDraftReview.ts';

const WORD = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;
const sentenceCap = 5;
const CITATION_CUE = /\([^()\n]{0,90}\b(?:1[5-9]\d{2}|20\d{2}|n\.d\.)[a-z]?\b[^()\n]{0,30}\)|\[\d+(?:\s*[-,–]\s*\d+)*\]|https?:\/\/|\bdoi\s*:/iu;
const STRONG_CLAIM = /\b(?:always|never|unquestionably|guarantees?|proves?|all studies|everyone|no one)\b/iu;
const SUPPORT_CUE = /\b\d+(?:[.,]\d+)?\s*(?:%|percent(?:age points)?\b)|\b(?:stud(?:y|ies)|research|surveys?|statistics|reports?|evidence)\s+(?:shows?|demonstrates?|proves?|finds?|found|suggests?|indicates?)\b/iu;
const FUZZY_OPENING = /^(?:this|that|it)\s+(?:shows?|proves?|indicates?|explains?|suggests?|demonstrates?|is|was|can|means)\b/iu;

export type DraftTipKind = 'clarity' | 'support' | 'structure';
export type DraftTip = { kind: DraftTipKind; paragraph: number; start: number; end: number; title: string; question: string };
export type DraftWritingReport = { words: number; paragraphs: number; tips: DraftTip[] };

function sentenceParts(text: string): Iterable<{ segment: string; index: number }> {
  if (typeof Intl.Segmenter === 'function') return new Intl.Segmenter('en', { granularity: 'sentence' }).segment(text);
  return Array.from(text.matchAll(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/gu), match => ({ segment: match[0], index: match.index }));
}

/** Text-pattern prompts only. No authorship, source verification, grading, or generated replacement prose. */
export function reviewDraftWriting(draft: string): DraftWritingReport {
  if (!draft.trim()) throw new Error('Paste a draft before asking for writing suggestions.');
  if (draft.length > MAX_RUBRIC_DRAFT) throw new Error('Review a section at a time if the draft exceeds 100,000 characters.');
  const tips: DraftTip[] = [], counts = { clarity: 0, support: 0, structure: 0 };
  const blocks = Array.from(draft.matchAll(/\S[\s\S]*?(?=\r?\n[^\S\r\n]*\r?\n|$)/gu));
  const add = (kind: DraftTipKind, paragraph: number, start: number, end: number, title: string, question: string) => {
    if (start >= end || counts[kind] >= sentenceCap) return;
    counts[kind]++;
    tips.push({ kind, paragraph, start, end, title, question });
  };
  for (const [index, block] of blocks.entries()) {
    const raw = block[0];
    const paragraph = index + 1;
    const start = block.index;
    const hasVisibleSourceCue = CITATION_CUE.test(raw);
    if ((raw.match(WORD)?.length ?? 0) >= 180) {
      add('structure', paragraph, start, start + raw.length, 'Check the focus of this long paragraph',
        'What is the one point this paragraph needs to make? If the topic shifts, consider starting a new paragraph there.');
    }
    for (const part of sentenceParts(raw)) {
      const sentence = part.segment.trim();
      if (!sentence) continue;
      const offset = start + part.index + (part.segment.length - part.segment.trimStart().length);
      const end = offset + sentence.length;
      if ((sentence.match(WORD)?.length ?? 0) >= 34) {
        add('clarity', paragraph, offset, end, 'Reread this long sentence',
          'Where does the main idea end and the explanation begin? If the reader has to hold several ideas at once, consider splitting it there.');
      } else if (FUZZY_OPENING.test(sentence)) {
        add('clarity', paragraph, offset, end, 'Make the reference clear',
          'What does the opening word refer to? If more than one thing fits, name the specific result, idea, or example.');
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
