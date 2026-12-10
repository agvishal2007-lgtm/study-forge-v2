import { collegeCourseIdentity } from './courseImportIdentity.ts';
import { meetingLinksIn } from './scheduleLinks.ts';
import { weekdayOf } from './calendarRules.ts';
import { isValidDate } from './plannerRules.ts';

/** Reads a pasted class schedule. This file only calculates, so it can be tested directly. */
export interface ScheduleRow {
  code: string;
  name: string;
  /** 0 is Sunday. */
  days: number[];
  startTime: string;
  endTime: string;
  location: string;
  /** Dates printed beside the class, if any. */
  startDate: string;
  endDate: string;
  /** A date explicitly printed in a daily agenda, not a guessed recurrence. */
  agendaDate?: AgendaDate;
  meetingUrl?: string;
  section?: string;
}

const pad = (value: number) => String(value).padStart(2, '0');

const DAY_NAMES: [RegExp, number][] = [
  [/^su(n(day)?)?$/i, 0], [/^mo(n(day)?)?$/i, 1], [/^tu(e(s(day)?)?)?$/i, 2], [/^we(d(nesday)?)?$/i, 3],
  [/^th(u(r(s(day)?)?)?)?$/i, 4], [/^fr(i(day)?)?$/i, 5], [/^sa(t(urday)?)?$/i, 6],
];
const LETTERS: Record<string, number> = { U: 0, M: 1, T: 2, W: 3, R: 4, F: 5, S: 6 };

const dayName = (word: string) => DAY_NAMES.find(([pattern]) => pattern.test(word))?.[1];

/** Understands MWF, TR, TTh, MoWeFr, Mon/Wed, and Tuesday and Thursday. Returns null for anything else. */
export function readDays(text: string): number[] | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const words = trimmed.split(/\s*(?:[,/&+]|\band\b|\s)\s*/i).filter(Boolean);
  const named = words.map(dayName);
  const days = new Set<number>();
  if (named.every((day) => day !== undefined)) {
    named.forEach((day) => days.add(day as number));
  } else if (words.length === 1 && /^(?:Mo|Tu|We|Th|Fr|Sa|Su){2,7}$/.test(trimmed)) {
    (trimmed.match(/../g) ?? []).forEach((word) => days.add(dayName(word) as number));
  } else if (words.every((word) => /^(?:Th|[MTWRFSU])+$/.test(word))) {
    (words.join('').match(/Th|[MTWRFSU]/g) ?? []).forEach((word) => days.add(word === 'Th' ? 4 : LETTERS[word]));
  } else {
    return null;
  }
  return [...days].sort((a, b) => a - b);
}

const TIME_RANGE = /\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m?\.?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m?\.?(?![a-z])|\b(\d{1,2})(?::(\d{2}))?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m?\.?(?![a-z])|\b(\d{1,2}):(\d{2})\s*(?:-|–|—|to)\s*(\d{1,2}):(\d{2})\b/i;

const clock = (hour: number, minute: number) => `${pad(hour)}:${pad(minute)}`;
const to24 = (hour: number, meridiem: string) => {
  if (hour < 1 || hour > 12) return hour;
  const pm = meridiem.toLowerCase() === 'p';
  return (hour % 12) + (pm ? 12 : 0);
};

function readTimes(found: RegExpMatchArray): { startTime: string; endTime: string } | null {
  let start: [number, number];
  let end: [number, number];
  if (found[1] !== undefined) {
    start = [to24(+found[1], found[3]), +(found[2] ?? 0)];
    end = [to24(+found[4], found[6]), +(found[5] ?? 0)];
  } else if (found[7] !== undefined) {
    // Only the end says AM or PM, so the start takes the same one unless that would put it after the end.
    end = [to24(+found[9], found[11]), +(found[10] ?? 0)];
    start = [to24(+found[7], found[11]), +(found[8] ?? 0)];
    if (start[0] * 60 + start[1] >= end[0] * 60 + end[1]) start = [to24(+found[7], found[11].toLowerCase() === 'p' ? 'a' : 'p'), start[1]];
  } else {
    // No AM or PM at all. Classes don't meet at 2 in the morning, so low hours are afternoon.
    const guess = (hour: number) => (hour >= 1 && hour <= 7 ? hour + 12 : hour);
    start = [guess(+found[12]), +found[13]];
    end = [guess(+found[14]), +found[15]];
  }
  if (start[0] > 23 || end[0] > 23 || start[1] > 59 || end[1] > 59) return null;
  if (start[0] * 60 + start[1] >= end[0] * 60 + end[1]) return null;
  return { startTime: clock(...start), endTime: clock(...end) };
}

const CODE = /\b([A-Z]{2,5})[\s-]?(\d{3}[A-Z]?)\b(?:[\s-]*(?:section\s*)?\d{1,3}\b(?=\s*[-–—:|]))?/;
const DATE_RANGE = /\b(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4})\s*(?:-|–|—|to|through)\s*(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4})\b/i;
const isoDate = (date: string) => {
  if (!date.includes('/')) return date;
  const [month, day, year] = date.split('/');
  return `${year.length === 2 ? '20' + year : year}-${pad(+month)}-${pad(+day)}`;
};

/**
 * Text read from a picture often mixes up similar shapes inside times, such as 1O:5O or l0.00.
 * Only pieces that look like a time are touched, so names and rooms stay as they were read.
 */
export function cleanReadText(text: string): string {
  const digits = (piece: string) => piece.replace(/[Oo]/g, '0').replace(/[lI|]/g, '1').replace(/[Ss]/g, '5');
  return text
    .replace(/(?<![A-Za-z0-9])([0-9OlI|]{1,2})[:.;,]\s?([0-9OolI|Ss]{2})(?=\s*(?:[ap]\.?m|[AP]\.?M|[-–—~]|to\b|\s|$))/g, (_, hour, minute) => `${digits(hour)}:${digits(minute)}`)
    .replace(/(\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?)\s*[~_=]\s*(\d)/gi, '$1 - $2')
    .replace(/[ \t]{2,}/g, '   ');
}

const tidy = (text: string) => text.replace(/^[\s\-–—:|,.]+|[\s\-–—:|,.]+$/g, '');

/** Takes the days from the words just before the time, and returns what's left in front of them. */
function splitDays(before: string): { days: number[] | null; rest: string } {
  const pieces = before.trim().split(/\s+/);
  for (let take = Math.min(pieces.length, 7); take >= 1; take--) {
    const days = readDays(pieces.slice(-take).join(' '));
    if (days) return { days, rest: pieces.slice(0, -take).join(' ') };
  }
  return { days: null, rest: before };
}

/** A spreadsheet can put the start and end of a class in separate adjacent columns. */
function scheduleLine(original: string): string {
  const cells = original.split('\t').map((cell) => cell.trim());
  const clockCell = /^\d{1,2}:\d{2}(?:\s*[ap]\.?m\.?)?$/i;
  const start = cells.findIndex((cell, index) => clockCell.test(cell) && clockCell.test(cells[index + 1] ?? ''));
  if (start >= 0) cells.splice(start, 2, `${cells[start]} - ${cells[start + 1]}`);
  return cells.join('   ').trim();
}

export interface AgendaDate {
  month: number;
  day: number;
  year?: number;
  weekday?: number;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DAY_HEAD = /^(Sun(?:day)?|Mon(?:day)?|Tue(?:s(?:day)?)?|Wed(?:nesday)?|Thu(?:rs?(?:day)?)?|Fri(?:day)?|Sat(?:urday)?)[,.]?\s+/i;

function agendaHeading(line: string): AgendaDate | null {
  const prefix = line.match(DAY_HEAD);
  const weekday = prefix ? dayName(prefix[1]) : undefined;
  const rest = prefix ? line.slice(prefix[0].length) : line;
  const iso = rest.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return { year: +iso[1], month: +iso[2], day: +iso[3], weekday };
  const slash = rest.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
  if (slash && (prefix || slash[3])) return { month: +slash[1], day: +slash[2], year: slash[3] ? +slash[3] : undefined, weekday };
  const named = rest.match(/^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:[ ,]+(\d{4}))?$/i);
  if (!named) return null;
  const word = named[1].toLowerCase();
  const month = MONTHS.findIndex(m => m === word || (word.length >= 3 && m.startsWith(word)));
  return month < 0 ? null : { month: month + 1, day: +named[2], year: named[3] ? +named[3] : undefined, weekday };
}

export function resolveAgendaDate(date: AgendaDate, suppliedYear: string): { date?: string; problem?: string } {
  const year = date.year?.toString() ?? suppliedYear.trim();
  if (!/^\d{4}$/.test(year)) return { problem: 'Enter the year shown on your original schedule.' };
  const value = `${year}-${pad(date.month)}-${pad(date.day)}`;
  if (!isValidDate(value)) return { problem: 'Check this date against your original schedule.' };
  if (date.weekday !== undefined && weekdayOf(value) !== date.weekday) {
    return { date: value, problem: 'This date does not fall on the printed weekday. Check the year or choose the correct date.' };
  }
  return { date: value };
}

function agendaTime(line: string): { startTime: string; endTime: string; title: string } | null {
  const plain = line.replace(/^(?:time|starts?|meeting time)\s*[:;]\s*/i, '');
  const range = plain.match(TIME_RANGE);
  if (range?.index === 0) {
    const times = readTimes(range);
    return times ? { ...times, title: tidy(plain.slice(range[0].length)) } : null;
  }
  // A bare "2:00" has no reliable AM/PM. Only accept unambiguous 24-hour or labeled times.
  const single = plain.match(/^(\d{1,2}):(\d{2})(?:\s*([ap])\.?\s*m\.?)?(?=$|\s|[|–—])/i);
  if (!single) return null;
  const hour = +single[1], minute = +single[2];
  if (minute > 59 || (single[3] ? hour < 1 || hour > 12 : hour > 23)) return null;
  if (!single[3] && hour > 0 && hour <= 12 && !single[1].startsWith('0')) return null;
  const rest = plain.slice(single[0].length);
  if (/^\s*(?:[-–—]|to\b)\s*\d/i.test(rest)) return null;
  return { startTime: clock(single[3] ? to24(hour, single[3]) : hour, minute), endTime: '', title: tidy(rest) };
}

export function roomText(value: string): string {
  const room = value.trim();
  if (/^(?:(?:to be )?announced|t\.?b\.?a\.?)$/i.test(room)) return 'To be announced';
  if (/^(?:to be determined|t\.?b\.?d\.?)$/i.test(room)) return 'To be determined';
  return /^(?:not assigned|n\/?a|[-–—]+)$/i.test(room) ? '' : room;
}

/**
 * Read a source's agenda/list view without needing its name or URL. Accept day headings plus
 * separate meetings and only associate labeled rooms with the meeting directly above.
 */
function readAgenda(text: string): { rows: ScheduleRow[]; unread: string[]; remaining: string } {
  const rows: ScheduleRow[] = [], unread: string[] = [], remaining: string[] = [];
  const seen = new Set<string>();
  let date: AgendaDate | null = null;
  let entry: { startTime: string; endTime: string; title: string; location: string; original: string; meetingUrl?: string } | null = null;
  function flush() {
    if (!date || !entry) return;
    if (!entry.title) { unread.push(entry.original); entry = null; return; }
    const code = entry.title.match(CODE);
    const name = tidy(code ? entry.title.replace(code[0], '') : entry.title);
    const row: ScheduleRow = {
      code: code ? `${code[1]} ${code[2]}` : '', name, days: date.weekday === undefined ? [] : [date.weekday],
      startTime: entry.startTime, endTime: entry.endTime, location: entry.location, agendaDate: date, startDate: '', endDate: '',
      ...(entry.meetingUrl ? { meetingUrl: entry.meetingUrl } : {}),
    };
    const key = JSON.stringify(row);
    if (!seen.has(key)) { seen.add(key); rows.push(row); }
    entry = null;
  }
  for (const input of text.split(/\r?\n/)) {
    const line = input.trim();
    if (!line) continue;
    const heading = agendaHeading(line);
    if (heading) { flush(); date = heading; continue; }
    if (!date) { remaining.push(input); continue; }
    const time = agendaTime(line);
    if (time) {
      flush();
      const inlinePlace = time.title.match(/\s+(?:room|location|place|building)\s*[:;]\s*(.+)$/i);
      const links = meetingLinksIn(line);
      const rawPlace = inlinePlace?.[1] ?? '';
      entry = { ...time, title: inlinePlace ? tidy(time.title.slice(0, inlinePlace.index)) : time.title,
        location: roomText(rawPlace.replace(/https:\/\/\S+/gi, '')), original: line, meetingUrl: links.length === 1 ? links[0] : undefined };
      if (links.length > 1) unread.push(line);
      continue;
    }
    const place = line.match(/^(?:room|location|place|building(?:\/room)?)\s*[:;]\s*(.*)$/i);
    const links = meetingLinksIn(line);
    if (entry && links.length === 1 && (!entry.meetingUrl || entry.meetingUrl === links[0])) {
      entry.meetingUrl = links[0];
      if (place) entry.location = roomText(place[1].replace(/https:\/\/\S+/gi, ''));
      continue;
    }
    if (entry && links.length) { unread.push(line); continue; }
    if (place && entry) { entry.location = roomText(place[1]); continue; }
    if (/^(?:instructor|teacher|professor|e-?mail)\s*[:;]/i.test(line)) continue;
    if (/^(?:(?:time|starts?|meeting time)\s*[:;]\s*)?\d{1,2}:\d{2}/i.test(line)) {
      flush(); unread.push(line); continue;
    }
    if (entry && !entry.title && !place && line.length <= 180 && !/@/.test(line)) entry.title = line.replace(/^(?:course|subject|class)\s*:\s*/i, '');
    else unread.push(line);
  }
  flush();
  return { rows, unread, remaining: remaining.join('\n') };
}

/**
 * Reads what it can line by line. A line with a course code and no time names the class for the lines after it,
 * which is how most school portals print a schedule. Anything it can't read is handed back, never guessed.
 */
function eligibleEnrollmentLines(text: string) {
  const clusters: string[] = [], pending: string[] = [];
  const retained = () => {
    if (pending.length && !pending.some(line => /^(?:enrollment\s+)?status\s*[:;–—]?\s*(?:dropped|wait[- ]?listed|withdrawn|not enrolled|shopping cart)\b/i.test(line.trim()))) {
      clusters.push(pending.join('\n'));
    }
    pending.length = 0;
  };
  let previousCode = '';
  for (const original of text.split(/\r?\n/)) {
    const line = original.trim();
    // Existing same-line meeting rows have separate evidence and are parsed as before.
    const header = collegeCourseIdentity(line);
    const [lastSubject, lastNumber] = previousCode.split(' ');
    const [newSubject, newNumber] = (header?.code ?? '').split(' ');
    const repeatedCode = Boolean(header && previousCode && /^course\s+code\s*:/i.test(line) &&
      (previousCode === header.code || lastNumber && lastNumber === newNumber &&
        lastSubject.toLowerCase().startsWith(newSubject.toLowerCase())));
    if (header) {
      if (!repeatedCode) retained();
      previousCode = header.code;
    }
    if (!previousCode) clusters.push(original);
    else pending.push(original);
  }
  retained();
  return clusters.join('\n');
}

export function readSchedule(text: string): { rows: ScheduleRow[]; unread: string[] } {
  const agenda = readAgenda(eligibleEnrollmentLines(text));
  const rows = [...agenda.rows];
  const unread: { index: number; line: string }[] = [];
  let current = { code: '', name: '' };
  for (const [index, original] of agenda.remaining.split(/\r?\n/).entries()) {
    let line = scheduleLine(original);
    if (!line || /^(?:status|enrolled|credits?|grading|units?|class number|section(?: number)?|instructor|professor|teacher|course title|class title|course name)\b/i.test(line)) continue;
    const dates = line.match(DATE_RANGE);
    if (dates) line = `${line.slice(0, dates.index)}   ${line.slice((dates.index ?? 0) + dates[0].length)}`.trim();
    const time = line.match(TIME_RANGE);
    const times = time ? readTimes(time) : null;
    if (!time || !times) {
      const code = line.match(CODE);
      if (code) current = { code: `${code[1]} ${code[2]}`, name: tidy(line.replace(code[0], '')) };
      else if (time || /\b(mon|tue|wed|thu|fri)/i.test(line)) unread.push({ index, line: original.trim() });
      else if (current.code && !current.name && line.length <= 80) current.name = tidy(line);
      continue;
    }
    const before = line.slice(0, time.index);
    let after = line.slice((time.index ?? 0) + time[0].length);
    const split = splitDays(before);
    let { days } = split;
    let { rest } = split;
    if (!days) {
      // Some tables put the days just after the time.
      const next = after.trim().split(/\s+/)[0] ?? '';
      const found = readDays(next);
      if (found) {
        days = found;
        rest = before;
        after = after.replace(next, '');
      }
    }
    if (!days) {
      unread.push({ index, line: original.trim() });
      continue;
    }
    const code = rest.match(CODE);
    const codeAfter = after.match(CODE);
    if (code) {
      current = { code: `${code[1]} ${code[2]}`, name: tidy(rest.replace(code[0], '')) };
    } else if (codeAfter) {
      current = { code: `${codeAfter[1]} ${codeAfter[2]}`, name: tidy(rest) };
      after = after.replace(codeAfter[0], '');
    } else if (tidy(rest) && !/^(?:days?|days\s*(?:&|and)\s*times?|meeting days?|course|class)$/i.test(tidy(rest))) {
      current = { code: '', name: tidy(rest) };
    }
    if (!current.code && !current.name) {
      unread.push({ index, line: original.trim() });
      continue;
    }
    const links = meetingLinksIn(after);
    rows.push({
      code: current.code,
      name: current.name,
      days,
      ...times,
      location: roomText(tidy((links.length === 1 ? after.replace(/https:\/\/\S+/gi, '') : after).split(/\s{2,}|\|/).map(tidy).find(Boolean) ?? '')),
      ...(links.length === 1 ? { meetingUrl: links[0] } : {}),
      startDate: dates ? isoDate(dates[1]) : '',
      endDate: dates ? isoDate(dates[2]) : '',
    });
  }
  const already = (a: ScheduleRow, b: ScheduleRow) =>
    !a.agendaDate && a.days.join() === b.days.join() && a.startTime === b.startTime && a.endTime === b.endTime &&
    ((Boolean(a.code) && a.code.toLowerCase() === b.code.toLowerCase()) ||
      Boolean(a.name && b.name && (a.name.toLowerCase() === b.name.toLowerCase() ||
        (!a.code && a.name.toLowerCase() === `${b.code} ${b.name}`.trim().toLowerCase()))));
  // Preserve the known same-line formats. Add split-layout meetings only if not already read.
  const recovered = readEnrollmentBlocks(agenda.remaining);
  for (const extra of recovered.rows) {
    const stored = rows.find(row => already(row, extra));
    if (!stored) rows.push(extra);
    else {
      if (!stored.code && extra.code) { stored.code = extra.code; stored.name = extra.name; }
      if (!stored.location && extra.location) stored.location = extra.location;
      if (!stored.meetingUrl && extra.meetingUrl) stored.meetingUrl = extra.meetingUrl;
      if (!stored.section && extra.section) stored.section = extra.section;
    }
  }
  return { rows, unread: [...agenda.unread, ...unread.filter(({ index }) => !recovered.used.has(index)).map(({ line }) => line)] };
}

export interface ScheduleCourseDraft {
  code: string;
  title: string;
  section: string;
}

/** A course heading is evidence of enrollment-list content, not evidence of a timed meeting. */
export function findScheduleCourseDrafts(text: string, meetings: ScheduleRow[]): ScheduleCourseDraft[] {
  const compact = (value: string) => value.replace(/\s+/g, ' ').trim();
  const meetingCodes = new Set(meetings.map(row => row.code.toUpperCase()).filter(Boolean));
  const meetingNames = new Set(meetings.map(row => compact(row.name).toLowerCase()).filter(Boolean));
  const drafts = new Map<string, ScheduleCourseDraft>();
  const ignored = /^(?:academic|address|advisor|announced|appointment|available|building|class|classroom|college|course|credits?|date|department|end|enrolled|faculty|grade|instructor|last|line|location|meeting|professor|registration|room|section|semester|start|status|student|teacher|term|time|total|unit|university)$/i;
  let previous: ScheduleCourseDraft | undefined;
  for (const input of eligibleEnrollmentLines(text).split(/\r?\n/)) {
    const line = compact(input);
    if (!line) continue;
    const sectionLine = line.match(/^section(?:\s+(?:number|no\.?))?\s*[:#-]?\s*(\d{1,3}[A-Z]?)\b/i);
    if (sectionLine) {
      if (previous && !previous.section) previous.section = sectionLine[1];
      continue;
    }
    const titleLine = line.match(/^(?:course title|class title|title)\s*[:–—-]\s*(.{1,160})$/i);
    if (titleLine && previous?.code === previous?.title && previous) {
      previous.title = previous.code + ' ' + titleLine[1];
      continue;
    }
    const labeled = /^(?:(?:course|class)(?:\s+code)?)\s*[:–—]\s*/i.test(line);
    const plain = line.replace(/^(?:(?:course|class)(?:\s+code)?)\s*[:–—]\s*/i, '');
    // Do not treat clock/day fragments, personal metadata, or arbitrary descriptive lines as courses.
    if (!plain || plain.length > 240 || /https?:\/\/|@|\d{1,2}:\d{2}/i.test(plain) || /^room\b|^building\b/i.test(plain)) continue;
    const found = plain.match(/^([A-Za-z]{2,24})[\s-]*(\d{3}[A-Z]?)(?=$|[\s-–—:|])/i);
    if (!found) {
      const extended = collegeCourseIdentity(line);
      if (extended && !meetingCodes.has(extended.code.toUpperCase()) && !meetingNames.has(extended.title.toLowerCase())) {
        const key = extended.code.toUpperCase() + ':' + extended.section;
        previous = { code: extended.code, title: [extended.code, extended.title].filter(Boolean).join(' '), section: extended.section };
        if (!drafts.has(key)) drafts.set(key, previous);
      }
      continue;
    }
    if (ignored.test(found[1])) continue;
    const department = found[1];
    const compactDept = department.length <= 5 && (department === department.toUpperCase() || labeled);
    let rest = plain.slice(found[0].length);
    const section = rest.match(/^\s*(?:-\s*|\s+section\s*[:#]?\s*)(\d{1,3}[A-Z]?)(?=$|[\s–—:|])/i)
      ?? rest.match(/\s+section(?:\s+number)?\s*[:#]?\s*(\d{1,3}[A-Z]?)\s*$/i);
    if (section) rest = rest.replace(section[0], '');
    const name = tidy(rest);
    if (!compactDept && !labeled && (!name || department.length < 4 || !/^[A-Z]/.test(department))) continue;
    const lookupCode = `${department.toUpperCase()} ${found[2].toUpperCase()}`;
    if (meetingCodes.has(lookupCode) || (name && meetingNames.has(name.toLowerCase()))) continue;
    const code = compactDept ? lookupCode : '';
    const title = [code || `${department} ${found[2]}`, name].filter(Boolean).join(' ');
    const key = `${lookupCode}:${section?.[1] ?? ''}`;
    previous = drafts.get(key) ?? { code, title, section: section?.[1] ?? '' };
    if (!drafts.has(key)) drafts.set(key, previous);
    if (drafts.size >= 100) break;
  }
  return [...drafts.values()].filter((draft, i, all) => all.findIndex(other => other.title === draft.title && other.section === draft.section) === i);
}

function enrollHeading(line: string): { code: string; name: string; section?: string } | null {
  const identity = collegeCourseIdentity(line);
  return identity ? { code: identity.code, name: identity.title, ...(identity.section ? {section:identity.section} : {}) } : null;
}
/**
 * Recover course-centric layouts after PDF/OCR has broken a meeting row across multiple lines.
 * A heading, day value and real time range are required. Never carry days/rooms across courses.
 */
function readEnrollmentBlocks(text: string): { rows: ScheduleRow[]; used: Set<number> } {
  const output: ScheduleRow[] = [];
  const used = new Set<number>();
  let course: { code: string; name: string; section?: string } | null = null;
  let days: number[] = [];
  let dayLine: number | undefined;
  let place = '';
  let startDate = '', endDate = '';
  let slot: { startTime: string; endTime: string; days: number[]; location: string; meetingUrl?: string; input: number; dayLine?: number; startDate: string; endDate: string } | null = null;
  let expectBareRoom = false;
  let field: 'days' | 'time' | 'place' | 'title' | null = null;
  const flush = () => {
    if (course && slot?.days.length) {
      const { input, dayLine, ...meeting } = slot;
      output.push({ ...course, ...meeting });
      used.add(input);
      if (dayLine !== undefined) used.add(dayLine);
    }
    slot = null;
  };
  // A weekday line is consumed only when the matching course has a meeting.
  // Track its position: different courses often print identical weekday lines.
  const attachDays = (found: number[], index: number) => {
    if (slot && !slot.days.length) { slot.days = found; slot.dayLine = index; }
    else { days = found; dayLine = index; }
  };
  for (const [index, original] of text.split(/\r?\n/).entries()) {
    const line = scheduleLine(original);
    if (!line) continue;
    const bareRoom = expectBareRoom && slot && !slot.location && !/^(?:credits?|enrolled|instructor|school|section|status|units?)\b/i.test(line) &&
      (/^(?:to be (?:announced|determined)|t\.?b\.?[ad]\.?)$/i.test(line) ||
        /^[A-Z][A-Za-z.'’&-]*(?:\s+[A-Za-z][A-Za-z.'’&-]*){0,7}\s+[A-Z]?\d{2,5}[A-Z]?$/u.test(line));
    expectBareRoom = false;
    if (bareRoom && slot) {
      const ambiguousHeader = enrollHeading(line);
      // A printed catalog code on its own can also look like a room. Require
      // a room-shaped line, not an abbreviated course header without a title.
      if (!ambiguousHeader || /^[A-Z][a-z]+/.test(line)) { slot.location = roomText(line); used.add(index); continue; }
    }
    const entry = enrollHeading(line);
    if (entry && course && /^(?:course|class)\s+code\s*:/i.test(line)
        && entry.code.split(' ')[1] === course.code.split(' ')[1]
        && course.code.split(' ')[0].toLowerCase().startsWith(entry.code.split(' ')[0].toLowerCase())) {
      // Some exports repeat the official code on its own label after the title/status table.
      course.name = entry.name || course.name;
      course.code = entry.code;
      continue;
    }
    if (entry) {
      flush();
      course = entry;
      days = []; dayLine = undefined; place = ''; startDate = ''; endDate = ''; field = null;
      continue;
    }
    const meetingInLine = line.match(TIME_RANGE);
    if (meetingInLine) {
      const prefix = splitDays(line.slice(0, meetingInLine.index)).rest;
      const inline = enrollHeading(tidy(prefix));
      if (inline) {
        flush();
        if (course?.code !== inline.code) { days = []; dayLine = undefined; place = ''; startDate = ''; endDate = ''; }
        course = inline;
      }
    }
    if (!course) continue;
    const title = line.match(/^(?:course\s+title|class\s+title|course\s+name|title)\s*[:–—-]\s*(.{1,160})$/i);
    if (title) { course.name = title[1].trim(); field = null; continue; }
    if (/^(?:course title|class title|course name|title)\s*:?$/i.test(line)) { field = 'title'; continue; }
    if (field === 'title') {
      if (line.length <= 160 && !/[:{}@]|^(?:status|instructor|section|room|days|times|credits?|units?)\b/i.test(line)) { course.name = line; field = null; continue; }
      field = null;
    }
    const section = line.match(/^section\s*(?:#|number|no\.?)?\s*[:#]?\s*([A-Z]?\d{1,3}[A-Z]?)\b/i)?.[1];
    if (section) {
      flush(); // The next section's dates and weekdays must not change a previous meeting.
      course.section = section;
      days = []; dayLine = undefined; place = ''; startDate = ''; endDate = '';
    }
    const printedDays = line.match(/\b(?:meeting )?days?\s*[:;]\s*([^|]+?)(?=\s+(?:times?|room|location|meeting dates)\s*[:;]|$)/i);
    const labeledDays = printedDays ? readDays(tidy(printedDays[1])) : null;
    if (labeledDays && !/^days?\s*[:;]/i.test(line)) {
      attachDays(labeledDays, index);
    }
    const dates = line.match(DATE_RANGE);
    const range = line.match(TIME_RANGE);
    if (range && readTimes(range)) flush();
    if (dates) {
      const first = isoDate(dates[1]), last = isoDate(dates[2]);
      if (isValidDate(first) && isValidDate(last) && last >= first) {
        if (slot) { slot.startDate = first; slot.endDate = last; }
        else { startDate = first; endDate = last; }
      }
    }
    if (range) {
      const times = readTimes(range);
      if (!times) continue;
      const prefix = line.slice(0, range.index).replace(/^(?:days?(?:\s*(?:&|and)\s*times?)?|times?|meeting times?)\s*[:;–—]\s*/i, '');
      const suffix = line.slice((range.index ?? 0) + range[0].length);
      const explicitDays = splitDays(tidy(prefix)).days ?? readDays(tidy(suffix));
      const inlineRoom = suffix.match(/\b(?:room|location|place|building)\s*[:;]\s*(.+)$/i);
      const links = meetingLinksIn(line);
      slot = { ...times, input: index, dayLine: explicitDays ? undefined : dayLine, startDate, endDate, days: explicitDays ?? days, location: inlineRoom ? roomText(inlineRoom[1].replace(/https:\/\/\S+/gi, '')) : place,
        ...(links.length === 1 ? { meetingUrl: links[0] } : {}) };
      expectBareRoom = Boolean(course.section && labeledDays === null && /^(?:times?|meeting times?)\s*[:;]/i.test(line));
      days = []; dayLine = undefined; place = ''; startDate = ''; endDate = ''; field = null;
      continue;
    }
    const labels = line.match(/^(days?(?:\s*(?:&|and)\s*times?)?|meeting days?|times?|meeting times?|room|location|place|building(?:\/room)?)\s*(?:[:;–—]\s*(.*))?$/i);
    if (labels) {
      const value = labels[2]?.trim() ?? '';
      if (/^room|^location|^place|^building/i.test(labels[1])) {
        if (value) {
          const location = roomText(value.replace(/https:\/\/\S+/gi, ''));
          if (slot) slot.location = location;
          else place = location;
          const links = meetingLinksIn(value);
          if (slot && links.length === 1 && !slot.meetingUrl) slot.meetingUrl = links[0];
          field = null;
        } else field = 'place';
      } else {
        const found = readDays(value);
        if (found) {
          attachDays(found, index);
          field = null;
        } else field = /days?/i.test(labels[1]) ? 'days' : 'time';
      }
      continue;
    }
    const found = readDays(line);
    if (found) {
      attachDays(found, index);
      field = null;
      continue;
    }
    if (field === 'place' && !dates && !/^(?:instructor|teacher|status|section|class number|units?|grading|credits?|campus|meeting dates)\b/i.test(line) && line.length <= 120) {
      const location = roomText(line.replace(/https:\/\/\S+/gi, ''));
      if (slot) slot.location = location;
      else place = location;
      field = null;
    }
    if (slot && !slot.meetingUrl) {
      const links = meetingLinksIn(line);
      if (links.length === 1) slot.meetingUrl = links[0];
    }
  }
  flush();
  return { rows: output, used };
}

/** Used by labeled school periods; returns only a real time range, never a period number. */
export function printedScheduleTimeRange(input: string) {
  const range = cleanReadText(input).match(TIME_RANGE);
  return range ? readTimes(range) : null;
}
