import { addDays, weekdayOf } from './calendarRules.ts';
import { isValidDate } from './plannerRules.ts';
import { rotationDayOn, SCHOOL_WEEK, schoolWeek, type Rotation } from './rotationRules.ts';
import type { SchoolLevel } from './schoolLevelRules.ts';

export type MeetingPattern = 'school-days' | 'weekly' | 'rotation' | 'dates';

export function defaultMeetingPattern(level: SchoolLevel, hasRotation: boolean): MeetingPattern {
  if ((level === 'high' || level === 'middle') && hasRotation) return 'rotation';
  return level === 'college' || level === 'high' ? 'weekly' : 'school-days';
}

export interface ManualMeetings {
  pattern: MeetingPattern;
  days: number[];
  cycleDays: number[];
  datesText: string;
}

export function manualMeetingDates(row: ManualMeetings, range: { first: string; last: string }, options: {
  rotation: Rotation | null;
  closed: string[];
  skipCycle: string[];
}): { dates: string[]; problem?: string } {
  const { first, last } = range;
  if (row.pattern === 'dates') {
    const tokens = row.datesText.split(/[\s,;]+/).filter(Boolean);
    if (!tokens.length || tokens.some((date) => !isValidDate(date))) return { dates: [], problem: 'Enter valid meeting dates in YYYY-MM-DD format.' };
    const dates = [...new Set(tokens)].sort();
    return dates.length > 400 ? { dates: [], problem: 'Enter up to 400 meeting dates at a time.' } : { dates };
  }
  if (!isValidDate(first) || !isValidDate(last) || last < first) return { dates: [], problem: 'Choose the first and last days in order.' };

  const closed = new Set(options.closed);
  const rotation = options.rotation;
  let weekdays: number[];
  let cycle: Rotation | undefined;
  if (row.pattern === 'rotation') {
    if (!rotation || !isValidDate(rotation.anchor) || !rotation.weekdays.includes(weekdayOf(rotation.anchor)) || closed.has(rotation.anchor)) {
      return { dates: [], problem: 'Choose a known rotation date when school was open.' };
    }
    if (!row.cycleDays.some((day) => day >= 0 && day < rotation.length)) return { dates: [], problem: 'Choose at least one rotation day.' };
    cycle = rotation;
    weekdays = rotation.weekdays;
  } else {
    weekdays = row.pattern === 'school-days' ? rotation?.weekdays ?? SCHOOL_WEEK : row.days;
  }
  if (!schoolWeek(weekdays).length) return { dates: [], problem: 'Choose at least one weekday.' };
  const dates: string[] = [];
  const span = (Date.parse(last) - Date.parse(first)) / 86_400_000;
  for (let offset = 0; offset <= span && dates.length <= 400; offset++) {
    const day = addDays(first, offset);
    if (closed.has(day) || !weekdays.includes(weekdayOf(day))) continue;
    const rotationDay = cycle ? rotationDayOn(cycle, day, options.skipCycle) : null;
    if (!cycle || (rotationDay !== null && row.cycleDays.includes(rotationDay))) dates.push(day);
  }
  if (dates.length > 400) return { dates: [], problem: 'Shorten the range to 400 meetings or fewer.' };
  return dates.length ? { dates } : { dates, problem: 'There are no meetings in this date range.' };
}
