/** When to head out: class time, less the trip, less a few minutes to pack up. Only calculates. */
export interface Outing { key: string; title: string; startTime: string; endTime: string; location: string; online: boolean; travel: number }
export interface Leave { outing: Outing; startsIn: number; leaveBy: string; leaveIn: number }
export const PACK_CHOICES = [0, 5, 10, 15];
export const DEFAULT_PACK = 5;
/** How long before it's time to pack up that the reminder appears. */
const NOTICE = 5;
const toMinutes = (time: string) => { const [hours, minutes] = time.split(':').map(Number); return hours * 60 + minutes; };
const toTime = (value: number) => { const safe = Math.max(0, value); return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`; };

/** The next thing to leave for, once it's time to get ready. Null while there's nothing to do yet. */
export function timeToLeave(outings: Outing[], time: string, pack: number): Leave | null {
  const now = toMinutes(time);
  const timed = outings.filter((outing) => outing.startTime).sort((a, b) => a.startTime.localeCompare(b.startTime));
  for (const outing of timed) {
    const start = toMinutes(outing.startTime);
    if (start <= now) continue;
    const leave = start - outing.travel;
    let show = leave - pack - NOTICE;
    // Nobody is told to pack up in the middle of the class before. It waits until that one ends.
    for (const other of timed) {
      if (other === outing || !other.endTime) continue;
      const end = toMinutes(other.endTime);
      if (toMinutes(other.startTime) < start && end > show && end < start) show = end;
    }
    if (now < show) continue;
    return { outing, startsIn: start - now, leaveBy: toTime(leave), leaveIn: leave - now };
  }
  return null;
}
