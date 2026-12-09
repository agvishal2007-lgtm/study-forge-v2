import type { NewClass } from './calendar';
import { addDays } from './calendarRules.ts';
import { isValidDate } from './plannerRules.ts';

const validTime = (value: string) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
export const validScheduleZone = (timeZone: string) => {
  if (!timeZone || /^[+-]/.test(timeZone)) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone }); return true; }
  catch { return false; }
};

type Meeting = { date: string; title: string; location: string; start: string; end: string };
export function googleScheduleBatch(classes: NewClass[], includeStartMarkers = false) {
  const included = new Map<string, Meeting>();
  const missingEnd = new Set<string>();
  for (const item of classes) for (const date of item.dates) {
    if (!isValidDate(date)) continue;
    const key = JSON.stringify([date, item.title, item.startTime]);
    const hasRange = validTime(item.startTime) && validTime(item.endTime) && item.endTime > item.startTime;
    if (!hasRange && (!includeStartMarkers || !validTime(item.startTime))) {
      missingEnd.add(key);
      continue;
    }
    if (!hasRange && included.get(key)?.end) continue;
    included.set(key, { date, title: item.title, location: item.location, start: item.startTime, end: hasRange ? item.endTime : '' });
  }
  for (const key of included.keys()) missingEnd.delete(key);
  return { included: [...included.values()], withoutTimeRange: missingEnd.size };
}

export async function googleScheduleEvent(row: Meeting, zone: string) {
  // Google accepts lowercase hex (a subset of base32hex) for the caller-supplied event ID.
  // Retrying the same meeting should never overwrite an existing event or create another copy.
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(['studyforge-class', row.date, row.title, row.start])));
  const id = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
  const start = { dateTime: `${row.date}T${row.start}:00`, timeZone: zone };
  const common = { id, location: row.location || undefined, visibility: 'private', start };
  if (row.end) return { ...common, summary: row.title, end: { dateTime: `${row.date}T${row.end}:00`, timeZone: zone } };
  const [hour, minute] = row.start.split(':').map(Number);
  const next = (hour * 60 + minute + 1) % 1440;
  const clock = [Math.floor(next / 60), next % 60].map(n => String(n).padStart(2, '0')).join(':');
  const day = next === 0 ? addDays(row.date, 1) : row.date;
  // The insert API requires an end even for a reminder about a class whose length is unknown.
  return {
    ...common, summary: `${row.title} (start only)`, transparency: 'transparent',
    description: 'Start-time marker from StudyForge. The end time was not listed in the schedule.',
    end: { dateTime: `${day}T${clock}:00`, timeZone: zone },
  };
}
