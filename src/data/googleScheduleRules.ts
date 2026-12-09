import type { NewClass } from './calendar';
import { addDays } from './calendarRules.ts';
import { withGoogleMeetingLink } from './scheduleLinks.ts';
import { isValidDate } from './plannerRules.ts';

const validTime = (value: string) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
export const validScheduleZone = (timeZone: string) => {
  if (!timeZone || /^[+-]/.test(timeZone)) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone }); return true; }
  catch { return false; }
};

type Meeting = { date: string; title: string; location: string; start: string; end: string; meetingUrl?: string };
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
    included.set(key, { date, title: item.title, location: item.location, start: item.startTime, end: hasRange ? item.endTime : '', meetingUrl: item.meetingUrl });
  }
  for (const key of included.keys()) missingEnd.delete(key);
  return { included: [...included.values()], withoutTimeRange: missingEnd.size };
}

export async function googleScheduleEventId(row: Pick<Meeting, 'date' | 'title' | 'start'>) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(['studyforge-class', row.date, row.title, row.start])));
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
}

export async function googleScheduleEvent(row: Meeting, zone: string) {
  const id = await googleScheduleEventId(row);
  const start = { dateTime: `${row.date}T${row.start}:00`, timeZone: zone };
  const common = { id, location: row.location || undefined, visibility: 'private', start };
  const meetingUrl = row.meetingUrl ?? '';
  if (row.end) return { ...common, summary: row.title, description: withGoogleMeetingLink('', meetingUrl) || undefined, end: { dateTime: `${row.date}T${row.end}:00`, timeZone: zone } };
  const [hour, minute] = row.start.split(':').map(Number);
  const next = (hour * 60 + minute + 1) % 1440;
  const clock = [Math.floor(next / 60), next % 60].map(n => String(n).padStart(2, '0')).join(':');
  const day = next === 0 ? addDays(row.date, 1) : row.date;
  // The insert API requires an end even for a reminder about a class whose length is unknown.
  return {
    ...common, summary: `${row.title} (start only)`, transparency: 'transparent',
    description: withGoogleMeetingLink('Start-time marker from StudyForge. The end time was not listed in the schedule.', meetingUrl),
    end: { dateTime: `${day}T${clock}:00`, timeZone: zone },
  };
}
