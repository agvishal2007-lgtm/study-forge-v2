import { plannerRubricProblem } from './types.ts';

export const MAX_RUBRIC_DRAFT = 100_000;
const WORD = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;
const ignored = new Set('include includes should must provide using write every your each use from does with clearly consistently demonstrate demonstrates explains explanation sufficient establishes relevant rubric criterion requirement points'.split(' '));
export type DraftState = 'found' | 'revise' | 'manual';
export interface RubricReviewRow {
  line: number; original: string; points: number | null; state: DraftState;
  evidence: string; next: string;
}
const clean = (s: string) => s.trim().replace(/^(?:[•*+-]|\d{1,2}[.)])\s+/u, '').replace(/[.!]$/u, '');
const tokens = (s: string) => (s.toLowerCase().match(WORD) ?? []).filter(token => token.length >= 4 && !ignored.has(token) && !/^\d+$/u.test(token));
const amount = (value: string) => Number(value.replaceAll(',', ''));
const nextCheck = (label: string) => {
  if (/cit(?:e|ation)|bibliograph|reference|works cited/i.test(label)) return 'Pair each borrowed claim with its citation, then check that the entry appears in your reference list.';
  if (/thesis|argument|position|claim/i.test(label)) return 'Point to your thesis and check whether each main section supports it.';
  if (/analysis|analyz|explain|why|reasoning/i.test(label)) return 'Find a passage that explains how or why the evidence answers the question. Add reasoning if it only describes what happened.';
  if (/evidence|example|source|support/i.test(label)) return 'Point to a specific example or source and explain how it supports the claim.';
  if (/format|font|margin|spacing|layout|file type/i.test(label)) return 'Check this in the original file. Pasted text cannot verify layout, document format, or visual styling.';
  if (/calculat|accurac|result|figure|data|table/i.test(label)) return 'Recheck the reasoning, numbers, units, and any figures in the original file.';
  return 'Find the part of your draft that addresses this line and check it against the instructor’s exact wording.';
};

export function checkRubricDraft(rubric: string, draft: string): RubricReviewRow[] {
  const problem = plannerRubricProblem('Draft review', rubric);
  if (problem) throw new Error(problem);
  if (!draft.trim()) throw new Error('Paste your draft first.');
  if (draft.length > MAX_RUBRIC_DRAFT) throw new Error('This draft is over 100,000 characters. Review it in sections; no text was cut.');
  const lines = draft.split(/\r\n?|\n/u).map(line => line.trim()).filter(Boolean);
  const lower = lines.map(line => line.toLowerCase());
  const wordCount = draft.match(WORD)?.length ?? 0;
  // Index the first location of each useful term. Repeated terms and approximate leads never count as proof.
  const tokenLines = new Map<string, number[]>();
  for (const [index, line] of lines.entries()) for (const token of new Set(tokens(line))) {
    const bucket = tokenLines.get(token) ?? [];
    if (bucket.length < 12) bucket.push(index);
    tokenLines.set(token, bucket);
  }
  return rubric.split(/\r\n?|\n/u).flatMap((original, index) => {
    if (!original.trim()) return [];
    const explicit = /^\s*(\d{1,4}(?:\.\d{1,2})?)\s*\|\s*(\S.*)$/u.exec(original);
    const points = explicit && amount(explicit[1]) > 0 ? amount(explicit[1]) : null;
    const label = clean(explicit?.[2] ?? original);
    const row = (state: DraftState, evidence: string, next: string): RubricReviewRow =>
      ({ line:index + 1, original, points, state, evidence, next });
    const range = /^(\d[\d,]*)\s*(?:[-–—]|to)\s*(\d[\d,]*)\s+words$/iu.exec(label);
    const minimum = /^(?:at least|minimum(?: of)?)\s+(\d[\d,]*)\s+words$/iu.exec(label);
    const maximum = /^(?:at most|maximum(?: of)?)\s+(\d[\d,]*)\s+words$/iu.exec(label);
    if (range || minimum || maximum) {
      const low = range ? amount(range[1]) : minimum ? amount(minimum[1]) : 0;
      const high = range ? amount(range[2]) : maximum ? amount(maximum[1]) : Infinity;
      if (Number.isSafeInteger(low) && (high === Infinity || Number.isSafeInteger(high)) && high >= low) {
        const next = wordCount < low ? `Add at least ${low - wordCount} words.` : wordCount > high ? `Trim at least ${wordCount - high} words.` :
          'Within the stated range. Check which sections your instructor counts.';
        return [row(wordCount < low || wordCount > high ? 'revise' : 'found', `Approximate word count: ${wordCount.toLocaleString('en-US')}.`, next)];
      }
    }
    const heading = /^(?:include|use|add)\s+(?:an?\s+)?(?:heading|section)(?:\s+(?:named|called|titled))?\s+[“"]([^”"]{2,100})[”"]$/iu.exec(label)?.[1];
    if (heading) {
      const at = lower.indexOf(heading.trim().toLowerCase());
      return at >= 0
        ? [row('found', `Standalone heading text: “${lines[at]}”`, 'Confirm that it is styled correctly in the original document.')]
        : [row('revise', 'No exact standalone heading was found in the pasted text.', 'Check the required wording and whether that section was included in the paste.')];
    }
    const phrase = /^(?:include|use|mention)\s+[“"]([^”"]{2,100})[”"]$/iu.exec(label)?.[1];
    if (phrase) {
      const at = lower.findIndex(line => line.includes(phrase.toLowerCase()));
      const start = at < 0 ? 0 : Math.max(0, lower[at].indexOf(phrase.toLowerCase()) - 40);
      return at >= 0
        ? [row('found', `Exact phrase: “${lines[at].slice(start, start + 160)}”`, 'Check that the phrase does the job the rubric asks for.')]
        : [row('revise', 'No exact phrase match in the pasted text.', 'Check whether the instructor requires that exact wording before adding it.')];
    }
    const relevant = new Map<number, number>();
    for (const token of new Set(tokens(label))) for (const at of tokenLines.get(token) ?? []) relevant.set(at, (relevant.get(at) ?? 0) + 1);
    let best = -1, count = 1;
    for (const [line, matches] of relevant) if (matches > count) { best = line; count = matches; }
    return [row('manual', best < 0 ? 'No obvious text match. That does not mean the requirement is missing.' :
      `Possible related excerpt: “${lines[best].slice(0, 220)}${lines[best].length > 220 ? '…' : ''}”`, nextCheck(label))];
  });
}

export function rubricPointRange(rows: RubricReviewRow[], values: Record<number, string>) {
  if (!rows.length || rows.some(row => row.points === null)) return null;
  let low = 0, high = 0, total = 0, scored = 0;
  for (const row of rows) {
    const cap = row.points!;
    total += cap;
    const input = values[row.line] ?? '';
    if (!input) { high += cap; continue; }
    if (!/^\d{1,4}(?:\.\d{1,2})?$/u.test(input) || Number(input) > cap) return null;
    const awarded = Number(input);
    scored++;
    low += awarded; high += awarded;
  }
  return { low: Math.round(low * 100) / 100, high: Math.round(high * 100) / 100,
    total: Math.round(total * 100) / 100, scored };
}
