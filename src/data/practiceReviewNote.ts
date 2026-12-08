import type { PracticeAttempt, PracticeQuestion, PracticeSet } from './types';

export const REVIEW_NOTE_MAX_BODY = 100_000;

export type ReviewEntry = {
  attempt: PracticeAttempt;
  question: PracticeQuestion;
  set: PracticeSet;
  answer: string;
};

/** A hard or guessed answer can merit review even if one recorded attempt was right. */
export const isReviewable = (attempt: PracticeAttempt): boolean =>
  attempt.result !== 'correct' || attempt.difficulty === 'Hard' || attempt.confidence === 'Guessing';

export function reviewEntries(
  attempts: readonly PracticeAttempt[],
  questions: ReadonlyMap<string, PracticeQuestion>,
  sets: ReadonlyMap<string, PracticeSet>,
): { rows: ReviewEntry[]; unavailable: number } {
  const rows: ReviewEntry[] = [];
  let unavailable = 0;
  for (const attempt of attempts) {
    if (!isReviewable(attempt)) continue;
    const question = questions.get(attempt.questionId);
    const set = sets.get(attempt.setId);
    // Attempt history stores the submitted answer, not a copy of the old question or answer key.
    // Never present a later edit as evidence for an earlier result.
    if (!question || !set || question.setId !== set.id || question.updatedAt > attempt.at) {
      unavailable++;
      continue;
    }
    const choice = question.correctOption === null ? undefined : question.options[question.correctOption];
    const answer = (question.options.length ? choice : question.modelAnswer || question.accepted.join(', '))?.trim();
    if (!question.prompt.trim() || !answer) {
      unavailable++;
      continue;
    }
    rows.push({ attempt, question, set, answer });
  }
  return { rows, unavailable };
}

export function reviewLabel(attempt: PracticeAttempt): string {
  return attempt.result === 'wrong' ? 'Missed'
    : attempt.result === 'partial' ? 'Partly right'
    : attempt.difficulty === 'Hard' ? 'Right, felt hard' : 'Right, guessed';
}

// One evidence field per line so a source's Markdown can't become new note sections.
const line = (text: string): string => text.replace(/\r?\n[ \t]*/g, ' ').trim();

export function reviewBody(rows: readonly ReviewEntry[]): string {
  return rows.map(({ attempt, question, answer, set }, index) => [
    '## ' + (index + 1) + '. ' + line(question.prompt),
    '- Result: ' + reviewLabel(attempt) + (attempt.selfChecked ? ' (self-checked)' : ''),
    '- Your answer: ' + (line(attempt.answer) || '(none recorded)'),
    '- ' + (question.options.length ? 'Answer key' : 'Model or accepted answer') + ': ' + line(answer),
    ...(question.explanation.trim() ? ['- Explanation: ' + line(question.explanation)] : []),
    '- Practice set: ' + line(set.name),
    ...(question.topic.trim() ? ['- Topic: ' + line(question.topic)] : []),
    ...(question.source.trim() ? ['- Original source: ' + line(question.source)] : []),
  ].join('\n')).join('\n\n');
}
