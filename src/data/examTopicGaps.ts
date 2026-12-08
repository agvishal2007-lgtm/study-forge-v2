import { latestAnswers } from './practiceRules.ts';
import type { PracticeAttempt, PracticeQuestion } from './types';

export type ExamTopicStatus = 'unpracticed' | 'needs-practice' | 'reviewed';

export interface ExamTopicGap {
  label: string;
  status: ExamTopicStatus;
  total: number;
  answered: number;
  correct: number;
  notFullyCorrect: number;
  unattempted: number;
}

/** Summarize the saved questions in scope, counting each question's latest practice result once. */
export function examTopicGaps(
  questions: PracticeQuestion[],
  attempts: PracticeAttempt[],
  labelOf: (question: PracticeQuestion) => string,
): ExamTopicGap[] {
  const currentSets = new Map(questions.map(question => [question.id, question.setId]));
  const latest = latestAnswers(attempts.filter(attempt => currentSets.get(attempt.questionId) === attempt.setId));
  const groups = new Map<string, { total: number; answered: number; correct: number }>();
  for (const question of questions) {
    const label = labelOf(question);
    const group = groups.get(label) ?? { total: 0, answered: 0, correct: 0 };
    const answer = latest.get(question.id);
    group.total += 1;
    if (answer) group.answered += 1;
    if (answer?.result === 'correct') group.correct += 1;
    groups.set(label, group);
  }
  return Array.from(groups, ([label, group]): ExamTopicGap => ({
    label,
    ...group,
    notFullyCorrect: group.answered - group.correct,
    unattempted: group.total - group.answered,
    status: group.answered === 0 ? 'unpracticed' : group.correct === group.total ? 'reviewed' : 'needs-practice',
  })).sort((a, b) => b.notFullyCorrect - a.notFullyCorrect || b.unattempted - a.unattempted || a.label.localeCompare(b.label));
}

export function examTopicPracticePath(label: string, courseId: string): string {
  return '/practice/session?' + new URLSearchParams({ mode: 'topic', topic: label, ...(courseId ? { course: courseId } : {}) }).toString();
}
