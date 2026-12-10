export type LearnCard = { id: string; front: string; back: string; sourceUrl?: string };
export type LearnStep = 'teach' | 'recognize' | 'recall';
type Task = { id: string; step: LearnStep };
export type LearnRound = { queue: Task[]; recalled: string[]; missed: string[] };
export type LearnAction = 'learned' | 'recognized' | 'recalled' | 'retry';
export const LEARN_GROUP_SIZE = 6;

const key = (value: string) => value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();

/** A safe auto-check: preserve signs, units, punctuation and case; ignore only spacing. */
export function matchesLearnAnswer(typed: string, saved: string): boolean {
  const format = (text: string) => text.normalize('NFC').trim().replace(/\s+/gu, ' ');
  return Boolean(format(typed)) && format(typed) === format(saved);
}

/** Reassemble an extractive fill-in prompt so the student can read the complete thought first. */
export const learnedExplanation = (card: LearnCard): string => card.front.includes('_____')
  ? card.front.replace('_____', () => card.back) : card.back;

export function usableLearnCards(cards: readonly LearnCard[]): LearnCard[] {
  const seen = new Set<string>();
  return cards.filter(card => {
    const front = key(card.front), back = key(card.back);
    const pair = JSON.stringify([front, back]);
    if (!front || !back || seen.has(pair)) return false;
    seen.add(pair);
    return true;
  });
}

/** Other saved answers are the only distractors. Conflicting prompts fall back to self-check. */
export function learnChoices(card: LearnCard, pool: readonly LearnCard[], random = Math.random): LearnCard[] {
  if (card.back.length > 230 || pool.some(other => key(other.front) === key(card.front) && key(other.back) !== key(card.back))) return [];
  const distinct = [card];
  const seen = new Set([key(card.back)]);
  for (const other of pool) {
    const answer = key(other.back);
    if (answer && other.back.length <= 230 && !seen.has(answer)) {
      distinct.push(other);
      seen.add(answer);
    }
    if (distinct.length === 4) break;
  }
  if (distinct.length < 3) return [];
  for (let i=distinct.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [distinct[i], distinct[j]] = [distinct[j], distinct[i]];
  }
  return distinct;
}

export const startLearnRound = (cards: readonly LearnCard[]): LearnRound => ({
  queue: cards.map(card => ({ id: card.id, step: 'teach' })),
  recalled: [],
  missed: [],
});

export function advanceLearnRound(round: LearnRound, action: LearnAction, hasChoices: boolean): LearnRound {
  const [current, ...rest] = round.queue;
  if (!current) return round;
  const { id, step } = current;
  if (action === 'learned' && step === 'teach') {
    return { ...round, queue: [...rest, { id, step: hasChoices ? 'recognize' : 'recall' }] };
  }
  if (action === 'recognized' && step === 'recognize') {
    return { ...round, queue: [...rest, { id, step: 'recall' }] };
  }
  if (action === 'recalled' && step === 'recall') {
    return { ...round, queue: rest, recalled: [...round.recalled, id] };
  }
  if (action === 'retry' && step !== 'teach') {
    return { ...round, queue: [...rest, { id, step: 'teach' }], missed: round.missed.includes(id) ? round.missed : [...round.missed, id] };
  }
  return round;
}
