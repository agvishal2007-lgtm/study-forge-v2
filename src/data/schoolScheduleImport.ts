import { schoolBreak, schoolExplicitCode, schoolSubjectTitle } from './courseImportIdentity.ts';
import { printedScheduleTimeRange, readDays, roomText } from './scheduleRules.ts';

export interface SchoolPeriodImportRow {
  key: string;
  period: string;
  title: string;
  code: string;
  dayLabel: string;
  weekdays: number[];
  rotationDay: number | null;
  startTime: string;
  endTime: string;
  room: string;
  isBreak: boolean;
}
const normalize = (s: string) => s.trim().replace(/\s+/g, ' ');
const period = (s: string, context = false): string => {
  const v = normalize(s);
  const explicit = v.match(/^(period|block|p|entry)\s*#?\s*(\d{1,2}[A-Z]?|[A-Z])$/i);
  if (explicit) return `${explicit[1].toLowerCase() === 'block' ? 'Block' : explicit[1].toLowerCase() === 'entry' ? 'Entry' : 'Period'} ${explicit[2].toUpperCase()}`;
  if (!context) return '';
  if (/^\d{1,2}[A-Z]?$/i.test(v)) return 'Period ' + v.toUpperCase();
  if (/^(?:advisory|homeroom|lunch(?:\s+(?:[A-Z]|\d+))?|recess|passing(?:\s+time)?|break|dismissal)$/i.test(v)) return v;
  return '';
};
const rotationIndex = (s: string): number | null => {
  const v = normalize(s);
  const letter = v.match(/^(?:day\s+)?([A-J])(?:\s+day)?$/i);
  if (letter) return letter[1].toUpperCase().charCodeAt(0) - 65;
  const index = v.match(/^day\s*(10|[1-9])$/i);
  return index ? +index[1] - 1 : null;
};
const days = (value: string) => {
  const v = normalize(value);
  // A bare T, F, or W in a Days column is a weekday, not a rotation letter.
  if (!v) return { dayLabel:'', rotationDay:null, weekdays:[] as number[] };
  const cycle = /\bday\b/i.test(v) && !/^(?:mon|tue|wed|thu|fri|sat|sun)/i.test(v) ? rotationIndex(v) : null;
  if (cycle !== null) return { dayLabel:v, rotationDay:cycle, weekdays:[] };
  return { dayLabel:v, rotationDay:null, weekdays:readDays(v) ?? [] };
};

const cells = (line: string) => line.includes('\t') ? line.split('\t').map(normalize)
  : line.includes('|') ? line.trim().replace(/^\||\|$/g, '').split('|').map(normalize)
  : line.trim().split(/ {2,}/).map(normalize);

/** Recognize explicit period schedules, not bell-only charts or a transcript full of grades. */
export function readSchoolPeriodImport(source: string): SchoolPeriodImportRow[] {
  const found = new Map<string, SchoolPeriodImportRow>();
  let fallbackDay = '';
  let header: { width:number; slot:number; name:number; code:number; day:number; room:number; start:number; end:number; schedule:number[]; labels:string[] } | null = null;
  const add = (slot: string, title: string, code: string, day: string, room: string, time: string) => {
    const hasBreak = schoolBreak(title) || (!title && schoolBreak(slot));
    const name = schoolSubjectTitle(title);
    if (!slot || (!name && !hasBreak)) return;
    const design = days(day);
    const range = printedScheduleTimeRange(time);
    const row: SchoolPeriodImportRow = { key: [slot, design.dayLabel, name, code].join('|'), period:slot, title:hasBreak ? (title || slot) : name,
      code:hasBreak ? '' : schoolExplicitCode(code), ...design, room:roomText(normalize(room)).slice(0, 120), isBreak:hasBreak,
      startTime:range?.startTime ?? '', endTime:range?.endTime ?? '' };
    if (found.size < 130 && !found.has(row.key)) found.set(row.key, row);
  };
  for (const original of source.split(/\r?\n/)) {
    const line = original.trim();
    if (!line) continue;
    const dayHeading = line.match(/^(day\s*[A-J1-9]|[A-J]\s+day|day\s*10)\s*[:–—-]?$/i);
    if (dayHeading) { fallbackDay = dayHeading[1]; header = null; continue; }
    const values = cells(original);
    const col = (regex:RegExp) => values.findIndex(value => regex.test(value));
    const slot = col(/^(period(?:\s+(?:number|no))?|block|entry|slot)$/i);
    const name = col(/^(?:course|class|subject)(?:\s+(?:name|title))?$|^title$/i);
    const grid = values.map((value,index) => ({value,index})).filter(({value}) => /\bday\b/i.test(value) && rotationIndex(value) !== null).map(({index}) => index);
    if (slot >= 0 && (name >= 0 || grid.length)) {
      header = { width:values.length, slot, name, code:col(/^(?:(?:course|class|subject)\s+code|sced(?:\s+code)?)$/i),
        day:col(/^(?:meeting )?days?$/i), room:col(/^(?:room(?:\s+(?:number|no))?|location|place)$/i),
        start:col(/^(?:start(?: time)?|time|starts)$/i), end:col(/^(?:end(?: time)?|ends)$/i), schedule:grid, labels:values };
      continue;
    }
    if (header && values.length >= header.width) {
      const place = values[header.room] ?? '';
      const time = [values[header.start], values[header.end]].filter(Boolean).join(' - ');
      const whichPeriod = period(values[header.slot] ?? '', true);
      if (whichPeriod) {
        if (header.schedule.length) {
          for (const at of header.schedule) add(whichPeriod, values[at] ?? '', '', header.labels[at], place, time);
        } else add(whichPeriod, values[header.name] ?? '', values[header.code] ?? '', values[header.day] ?? fallbackDay, place, time);
        continue;
      }
    }
    const labeled = line.match(/^((?:period|block|entry|p)\s*#?\s*(?:\d{1,2}[A-Z]?|[A-Z]))\s*[:–—|]\s*(.+)$/i);
    if (!labeled) continue;
    const parts = labeled[2].split(/\s*\|\s*/);
    const title = parts[0].replace(/^(?:course|class|subject)\s*:\s*/i, '');
    const detail = (pattern:RegExp) => parts.slice(1).map(item => item.match(pattern)?.[1]).find(Boolean) ?? '';
    const code = detail(/^(?:(?:class|course|subject)\s+code|SCED)\s*:\s*(.+)$/i);
    const room = detail(/^(?:room|location)\s*:\s*(.+)$/i);
    const day = detail(/^days?\s*:\s*(.+)$/i) || fallbackDay;
    const time = parts.slice(1).find(item => printedScheduleTimeRange(item)) ?? '';
    add(period(labeled[1]), title, code, day, room, time);
  }
  return [...found.values()].filter((row, _, all) => !row.isBreak || all.some(other => !other.isBreak));
}

/** Timed weekday rows are ordinary calendar meetings. A school block is not a calendar date. */
export const hasCalendarTimes = (row: SchoolPeriodImportRow): boolean =>
  !row.isBreak && row.weekdays.length > 0 && Boolean(row.startTime && row.endTime);
