/** A read-only plan for one study session, not a calendar schedule or a progress estimate. */
export const TIME_BUDGET_MAX = 480;

export const parseTimeBudget = (value: string): number | null => {
  const text = value.trim();
  if (!/^\d{1,3}$/u.test(text)) return null;
  const minutes = Number(text);
  return minutes >= 1 && minutes <= TIME_BUDGET_MAX ? minutes : null;
};

type EstimatedWork = { id: string; estimateHours: number | null };
type PlannedWork<T> = { item: T; start: number; end: number; minutes: number };
type DeferredWork<T> =
  | { item: T; kind: 'needs-estimate' }
  | { item: T; kind: 'too-long' | 'not-enough-left'; minutes: number; remaining: number };

export function estimateMinutes(hours: number | null): number | null {
  if (typeof hours !== 'number' || !Number.isFinite(hours) || hours <= 0 || hours > Number.MAX_SAFE_INTEGER / 60) return null;
  const exact = hours * 60;
  const whole = Math.round(exact);
  // Correct a representation artifact such as 11.000000000000002 without rounding real fractions down.
  const integral = Math.abs(exact - whole) <= Number.EPSILON * Math.max(1, exact) * 2;
  return Math.max(1, integral ? whole : Math.ceil(exact));
}

/**
 * Preserves the supplied priority order. A task can fit only with a known whole estimate; a
 * skipped task stays visible, and a lower-ranked task may fit the rest of the session.
 */
export function buildTimeBudgetPlan<T extends EstimatedWork>(ordered: readonly T[], budget: number) {
  if (!Number.isInteger(budget) || budget < 1 || budget > TIME_BUDGET_MAX) throw new RangeError('Invalid time budget.');
  const scheduled: PlannedWork<T>[] = [];
  const deferred: DeferredWork<T>[] = [];
  const seen = new Set<string>();
  let used = 0;
  for (const item of ordered) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const minutes = estimateMinutes(item.estimateHours);
    if (minutes === null) {
      deferred.push({ item, kind: 'needs-estimate' });
    } else {
      const remaining = budget - used;
      if (minutes > remaining) {
        deferred.push({ item, kind: minutes > budget ? 'too-long' : 'not-enough-left', minutes, remaining });
      } else {
        scheduled.push({ item, start: used, end: used + minutes, minutes });
        used += minutes;
      }
    }
  }

  return { scheduled, deferred, used, unused: budget - used };
}
