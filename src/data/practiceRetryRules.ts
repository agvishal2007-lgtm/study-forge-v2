import type { PracticeResult } from './types';

export type RetryDelay = 1 | 3;

export interface ScheduledRetry {
  questionId: string;
  dueAt: number;
}

export const RETRY_KEY = 'practice-retry-';

/** Calendar days, not 24-hour blocks, so tomorrow always starts at local midnight. */
export function retryDate(now: number, days: RetryDelay): number {
  const due = new Date(now);
  due.setHours(0, 0, 0, 0);
  due.setDate(due.getDate() + days);
  return due.getTime();
}

/** Excludes pending written checks and items whose reusable question is no longer there. */
export function retryMisses(items: readonly { questionId: string; result: PracticeResult | null }[], available: ReadonlySet<string>): string[] {
  return [...new Set(items
    .filter(({ questionId, result }) => available.has(questionId) && (result === 'wrong' || result === 'partial'))
    .map(({ questionId }) => questionId))];
}

export function validRetry(row: { id: string; value: unknown }): ScheduledRetry | null {
  if (!row.id.startsWith(RETRY_KEY) || typeof row.value !== 'number' || !Number.isFinite(row.value)
    || row.value <= 0 || !Number.isFinite(new Date(row.value).getTime())) return null;
  const questionId = row.id.slice(RETRY_KEY.length);
  return questionId ? { questionId, dueAt: row.value } : null;
}
