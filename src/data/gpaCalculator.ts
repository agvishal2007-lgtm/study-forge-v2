import { letterFor } from './schoolLevelRules.ts';
import { gradeToPercent } from './termRules.ts';

export const GPA_GRADES = ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-', 'F'] as const;

export function projectGpa(rows: { grade: string; credits: string }[], previous?: { gpa: string; credits: string }) {
  let credits = 0;
  let points = 0;
  let incomplete = 0;
  if (previous && (previous.gpa.trim() || previous.credits.trim())) {
    const average = Number(previous.gpa);
    const count = Number(previous.credits);
    if (!previous.gpa.trim() || !Number.isFinite(average) || average < 0 || average > 4 || !Number.isFinite(count) || count <= 0) {
      return { problem: 'Enter both your existing GPA (0 to 4) and the credits included in it.' } as const;
    }
    points += average * count;
    credits += count;
  }
  for (const row of rows) {
    if (!row.grade && !row.credits.trim()) continue;
    const count = Number(row.credits);
    if (!Number.isFinite(count) || count <= 0 || !GPA_GRADES.some((grade) => grade === row.grade)) { incomplete++; continue; }
    credits += count;
    points += letterFor(gradeToPercent(row.grade)).points * count;
  }
  return { gpa: credits ? points / credits : null, credits, incomplete } as const;
}
