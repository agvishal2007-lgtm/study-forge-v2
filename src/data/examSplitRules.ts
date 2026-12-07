import type { PlannerItem } from './types';

export type SplitExam = Pick<PlannerItem, 'id' | 'title' | 'dueDate' | 'dueTime' | 'priority'>;
export const MIN_USEFUL_BLOCK = 10;
const rank: Record<SplitExam['priority'], number> = { High: 0, Normal: 1, Low: 2 };

/** Split a student-provided budget, not calendar time. Each exam keeps its own row, even at zero. */
export function orderSplitExams<T extends SplitExam>(exams: readonly T[]) {
  return [...exams].sort((a, b) =>
    a.dueDate.localeCompare(b.dueDate)
    || (a.dueTime || '23:59').localeCompare(b.dueTime || '23:59')
    || rank[a.priority] - rank[b.priority]
    || a.title.localeCompare(b.title)
    || a.id.localeCompare(b.id),
  );
}

export function splitExamMinutes<T extends SplitExam>(exams: readonly T[], minutes: number) {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 720 || !exams.length) return [];
  const ordered = orderSplitExams(exams);
  const each = Math.floor(minutes / ordered.length);
  const remainder = minutes % ordered.length;
  return ordered.map((exam, index) => ({ exam, minutes: each + Number(index < remainder) }));
}
