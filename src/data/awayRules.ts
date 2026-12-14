/** Remembers, on this device only, the last day Study Forge was open, to notice a few days away. */
const LAST = 'study-forge-last-open';
const AWAY = 'study-forge-away';
export const AWAY_DAYS = 3;

const number = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;
const isDay = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value);

/** The days between two visits that had no visit at all, or 0 when it wasn't long enough to mention. */
export function daysAway(last: string | null, today: string): number {
  if (!isDay(last) || !isDay(today)) return 0;
  const between = number(today) - number(last) - 1;
  return between >= AWAY_DAYS ? between : 0;
}

/** What to say now. It stays, through reloads that same day, until the student puts it away. */
export function awayNow(today: string): { from: string; days: number } | null {
  try {
    const last = localStorage.getItem(LAST);
    const days = daysAway(last, today);
    if (last !== today) localStorage.setItem(LAST, today);
    if (days > 0 && last) {
      const away = { from: last, days, seen: today };
      localStorage.setItem(AWAY, JSON.stringify(away));
      return away;
    }
    const saved = JSON.parse(localStorage.getItem(AWAY) ?? 'null');
    if (saved && isDay(saved.from) && saved.seen === today && Number(saved.days) > 0) return { from: saved.from, days: Number(saved.days) };
    if (saved) localStorage.removeItem(AWAY);
  } catch { /* Without storage there's nothing to compare with. */ }
  return null;
}

export function finishAway(): void {
  try { localStorage.removeItem(AWAY); } catch { /* It goes away with the day anyway. */ }
}
