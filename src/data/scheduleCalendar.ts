import type { NewClass } from './calendar';
import { cleanMeetingUrl } from './scheduleLinks.ts';
import { stableId } from './calendarRules.ts';
import { isValidDate } from './plannerRules.ts';

const escapeText = (value: string) => value.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/[;,]/g, '\\$&');
const timeValue = (value: string) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) ? value.replace(':', '') + '00' : '';

/** Fold content lines at 75 UTF-8 octets without splitting a code point. */
function fold(line: string) {
  const encoder = new TextEncoder();
  let result = '', count = 0;
  for (const codePoint of line) {
    const size = encoder.encode(codePoint).length;
    if (count + size > 75) { result += '\r\n '; count = 1; }
    result += codePoint;
    count += size;
  }
  return result;
}

export function scheduleCalendarText(classes: NewClass[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//StudyForge//Class Schedule//EN', 'CALSCALE:GREGORIAN'];
  const exported = new Set<string>();
  for (const item of classes) {
    for (const date of item.dates) {
      if (!isValidDate(date)) continue;
      const day = date.replace(/-/g, '');
      const start = timeValue(item.startTime);
      const end = timeValue(item.endTime);
      const uid = stableId('class', item.title, date, item.startTime);
      if (exported.has(uid)) continue;
      exported.add(uid);
      lines.push('BEGIN:VEVENT', `UID:${uid}@studyforge`, `DTSTAMP:${stamp}`);
      lines.push(start ? `DTSTART:${day}T${start}` : `DTSTART;VALUE=DATE:${day}`);
      if (start && end && end > start) lines.push(`DTEND:${day}T${end}`);
      lines.push(`SUMMARY:${escapeText(item.title)}`);
      if (item.location) lines.push(`LOCATION:${escapeText(item.location)}`);
      const url = cleanMeetingUrl(item.meetingUrl ?? '');
      if (url) lines.push(`DESCRIPTION:${escapeText('Online meeting: ' + url)}`);
      lines.push('END:VEVENT');
    }
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

export function downloadScheduleCalendar(classes: NewClass[]) {
  const url = URL.createObjectURL(new Blob([scheduleCalendarText(classes)], { type: 'text/calendar;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'studyforge-class-schedule.ics';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
