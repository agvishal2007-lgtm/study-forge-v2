import type { Flashcard } from './types';

export const MIN_MATCH_PAIRS = 2;
export const MAX_MATCH_PAIRS = 6;
type MatchCard = Pick<Flashcard, 'id' | 'front' | 'back'>;

/** Skip ambiguous prompts and answers; matching should never penalize choosing equivalent text. */
export function matchableCards(cards: readonly MatchCard[]): MatchCard[] {
  const recognize = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  const fronts = new Set<string>();
  const backs = new Set<string>();
  const usable: MatchCard[] = [];
  for (const card of cards) {
    const front = recognize(card.front);
    const back = recognize(card.back);
    if (!front || !back || fronts.has(front) || backs.has(back)) continue;
    fronts.add(front);
    backs.add(back);
    usable.push(card);
  }
  return usable;
}

function shuffled<T>(entries: readonly T[], random: () => number): T[] {
  const result = [...entries];
  for (let index = result.length - 1; index > 0; index--) {
    const pick = Math.floor(random() * (index + 1));
    [result[index], result[pick]] = [result[pick], result[index]];
  }
  return result;
}

export function makeMatchRound(cards: readonly MatchCard[], random = Math.random, maxPairs = MAX_MATCH_PAIRS) {
  const terms = shuffled(matchableCards(cards), random).slice(0, Math.max(MIN_MATCH_PAIRS, Math.min(MAX_MATCH_PAIRS, maxPairs)));
  const answers = shuffled(terms, random);
  if (answers.length > 1 && answers.every((card, i) => card.id === terms[i].id)) {
    answers.push(answers.shift()!);
  }
  return { terms, answers };
}
