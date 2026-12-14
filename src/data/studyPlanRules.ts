import type { SchoolLevel } from './schoolLevelRules';
import type { CalendarEvent, PlannerItem } from './types';

/**
 * Builds a study plan by itself: it finds the free time around classes and events, then fills it
 * with sessions for the work that's due. Everything here only calculates, so it can be tested
 * directly, and the same records always give the same plan.
 */
export interface StudyTimes {
  /** Weekdays to study on, Sunday is 0. */
  days: number[];
  from: string;
  to: string;
  /** Minutes in one session. */
  session: number;
  /** The most minutes of suggested study in one day. */
  most: number;
  /** Free minutes kept after a class or the school day, to rest before studying. */
  rest: number;
  /** Minutes kept free for lunch and dinner. 0 means don't keep any. */
  lunch: number;
  dinner: number;
  /** Minutes kept free every study day for fun, friends or nothing at all. */
  leisure: number;
  /** Days whose evenings stay free, for friends and family. */
  evenings: number[];
  /** The school day, before college. Nothing is planned inside it. */
  schoolFrom: string;
  schoolTo: string;
}
/** Each school level starts from hours that suit that age. The student can change any of them. */
export const STUDY_TIMES: Record<SchoolLevel, StudyTimes> = {
  college: { days: [0, 1, 2, 3, 4, 5], from: '09:00', to: '21:00', session: 45, most: 180, rest: 30, lunch: 60, dinner: 60, leisure: 120, evenings: [5], schoolFrom: '', schoolTo: '' },
  high: { days: [0, 1, 2, 3, 4, 5], from: '09:00', to: '21:00', session: 45, most: 120, rest: 45, lunch: 45, dinner: 60, leisure: 120, evenings: [5], schoolFrom: '08:00', schoolTo: '15:00' },
  middle: { days: [0, 1, 2, 3, 4], from: '09:00', to: '20:00', session: 30, most: 60, rest: 45, lunch: 45, dinner: 60, leisure: 120, evenings: [], schoolFrom: '08:00', schoolTo: '15:00' },
  elementary: { days: [0, 1, 2, 3, 4], from: '09:00', to: '19:00', session: 15, most: 30, rest: 60, lunch: 45, dinner: 60, leisure: 120, evenings: [], schoolFrom: '08:30', schoolTo: '15:15' },
};
export const SESSION_CHOICES = [15, 20, 25, 30, 45, 60, 90];
export const DAILY_CHOICES = [15, 30, 45, 60, 90, 120, 180, 240, 300];
export const REST_CHOICES = [0, 15, 30, 45, 60, 90, 120];
export const MEAL_CHOICES = [0, 30, 45, 60, 90];
export const LEISURE_CHOICES = [0, 30, 60, 90, 120, 180, 240];
export const PLAN_DAYS = 14;
const BREAK = 15;
const SHORTEST = 15;
const EVENING = 17 * 60;

export interface PlanSession { key: string; itemId: string; title: string; courseId: string | null; date: string; startTime: string; endTime: string; minutes: number }
export interface PlanShort { item: PlannerItem; minutes: number }
export interface StudyPlan {
  sessions: PlanSession[];
  /** Work that didn't get all its time before it's due, and how many minutes are missing. */
  short: PlanShort[];
  /** Work with no estimate from the student, so a usual length was used. */
  guessed: string[];
  /** Lunch and dinner, kept free. */
  meals: Meal[];
}
/** Something that takes up time on a day: a class, an appointment, an event, a study block. */
export interface Busy {
  date: string; startTime: string; endTime: string; title?: string;
  /** Minutes to get there and back, and whether to keep rest time after it. */
  travel?: number; rest?: boolean;
}
export interface Meal { date: string; name: 'Lunch' | 'Dinner'; startTime: string; endTime: string }

const toMinutes = (time: string) => { const [hours, minutes] = time.split(':').map(Number); return hours * 60 + minutes; };
const toTime = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const dayOf = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
const dateAt = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);
const isTime = (value: unknown): value is string => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/u.test(value);

/** Reads saved choices carefully, so an odd or older record falls back to that level's usual times. */
export function cleanStudyTimes(value: unknown, level: SchoolLevel): StudyTimes {
  const usual = STUDY_TIMES[level];
  const saved = (value && typeof value === 'object' ? value : {}) as Partial<StudyTimes>;
  const pick = (given: unknown, choices: number[], fallback: number) => choices.includes(given as number) ? given as number : fallback;
  const weekdays = (given: unknown, fallback: number[]) => Array.isArray(given) ? [...new Set((given as number[]).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort() : fallback;
  const span = (from: unknown, to: unknown, a: string, b: string): [string, string] => isTime(from) && isTime(to) && from < to ? [from, to] : [a, b];
  const [from, to] = span(saved.from, saved.to, usual.from, usual.to);
  const [schoolFrom, schoolTo] = level === 'college' ? ['', ''] : span(saved.schoolFrom, saved.schoolTo, usual.schoolFrom, usual.schoolTo);
  return {
    days: weekdays(saved.days, usual.days),
    evenings: weekdays(saved.evenings, usual.evenings),
    from, to, schoolFrom, schoolTo,
    session: pick(saved.session, SESSION_CHOICES, usual.session),
    most: pick(saved.most, DAILY_CHOICES, usual.most),
    rest: pick(saved.rest, REST_CHOICES, usual.rest),
    lunch: pick(saved.lunch, MEAL_CHOICES, usual.lunch),
    dinner: pick(saved.dinner, MEAL_CHOICES, usual.dinner),
    leisure: pick(saved.leisure, LEISURE_CHOICES, usual.leisure),
  };
}

const ONLINE = /\b(online|virtual|remote|zoom|teams|meet|webex|asynchronous)\b|https?:/iu;
/** A room that isn't known yet. The class still meets somewhere, so it still takes time to get there. */
const NOT_YET_KNOWN = /\b(tba|tbd|arranged|announced|determined)\b/iu;
/** "Science Hall 204" is the building "Science Hall". Empty for an online class or no place. */
export function buildingOf(place: string): string {
  const text = place.trim().replace(/\s+/gu, ' ');
  if (!text || ONLINE.test(text) || NOT_YET_KNOWN.test(text) || /^(?:room|rm\.?|#)?\s*[a-z]{0,2}\d+[a-z]?$/iu.test(text)) return '';
  return text.replace(/[,\s]+(?:(?:room|rm\.?|#)\s*)?[a-z]{0,2}\d+[a-z]?$/iu, '').replace(/[,\s]+(?:room|rm\.?)$/iu, '').trim() || text;
}
/**
 * How long it takes to get to or from something. Never shown: the plan simply leaves the room. It
 * is an estimate by kind of place, since a real route lookup would cost money for every student.
 */
export function travelMinutes(entry: { location?: string; online?: boolean; kind?: string }, level: SchoolLevel): number {
  if (entry.online || (entry.location && ONLINE.test(entry.location))) return 0;
  if (entry.kind === 'Class') return level === 'college' ? 15 : 5;
  return entry.location ? 25 : 0;
}
/** Google Maps walking directions from wherever the student is to a building. Opened only by a tap. */
export const directionsTo = (place: string, school: string) =>
  `https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', destination: [buildingOf(place), school.trim()].filter(Boolean).join(', '), travelmode: 'walking' })}`;

/** How long work of each kind usually takes, only used when the student gave no estimate. */
const USUAL: Partial<Record<PlannerItem['type'], number>> = { Exam: 240, Project: 240, Quiz: 60, Assignment: 90, Reading: 60, 'To-do': 30 };
/** Younger students get shorter work, so the same kind of homework counts for less. */
const SHARE: Record<SchoolLevel, number> = { college: 1, high: 2 / 3, middle: .5, elementary: .25 };
export const usualMinutes = (type: PlannerItem['type'], level: SchoolLevel) => Math.max(SHORTEST, Math.round((USUAL[type] ?? 45) * SHARE[level] / 5) * 5);

const isOpen = (item: PlannerItem) => !item.hiddenFromList && !['Submitted', 'Waiting for Grade', 'Completed'].includes(item.status);

export function buildStudyPlan({ items, busy, reserved, times, now, level = 'college', schoolDays = [], skipped = [] }: {
  items: PlannerItem[];
  busy: Busy[];
  /** Study blocks already on the calendar. Their time counts toward the work they're for. */
  reserved: Pick<CalendarEvent, 'plannerItemId' | 'date' | 'startTime' | 'endTime' | 'completed'>[];
  times: StudyTimes;
  now: { date: string; time: string };
  level?: SchoolLevel;
  /** Dates the student is in school all day, before college. */
  schoolDays?: string[];
  /** Sessions the student took out, as "item id|date". */
  skipped?: string[];
}): StudyPlan {
  const today = dayOf(now.date);
  const open = items.filter((item) => isOpen(item) && item.dueDate && item.type !== 'Study session' && dayOf(item.dueDate) < today + PLAN_DAYS)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || (a.dueTime || '23:59').localeCompare(b.dueTime || '23:59')
      || Number(b.type === 'Exam') - Number(a.type === 'Exam') || Number(b.priority === 'High') - Number(a.priority === 'High') || a.title.localeCompare(b.title));
  const guessed: string[] = [];
  const left = new Map<string, number>();
  for (const item of open) {
    const own = typeof item.estimateHours === 'number' && item.estimateHours > 0 ? Math.round(item.estimateHours * 60) : null;
    if (own === null) guessed.push(item.id);
    const booked = reserved.filter((block) => block.plannerItemId === item.id && block.startTime && block.endTime)
      .reduce((sum, block) => sum + Math.max(0, toMinutes(block.endTime) - toMinutes(block.startTime)), 0);
    left.set(item.id, Math.max(0, (own ?? usualMinutes(item.type, level)) - booked));
  }

  // The free stretches of each study day, with rest, meals and getting around left out.
  const free = new Map<number, [number, number][]>();
  const room = new Map<number, number>();
  const meals: Meal[] = [];
  for (let day = today; day < today + PLAN_DAYS; day++) {
    const date = dateAt(day);
    const weekday = (day + 4) % 7;
    if (!times.days.includes(weekday)) { free.set(day, []); room.set(day, 0); continue; }
    let start = toMinutes(times.from);
    if (day === today) start = Math.max(start, Math.ceil((toMinutes(now.time) + 5) / 15) * 15);
    const end = Math.min(toMinutes(times.to), times.evenings.includes(weekday) ? EVENING : 24 * 60);
    const entries = busy.filter((entry) => entry.date === date && entry.startTime);
    const inSchool = schoolDays.includes(date) && Boolean(times.schoolFrom);
    // Getting there and back, then time to relax, are kept free around each thing.
    const blocked = entries.map((entry) => {
      const begins = toMinutes(entry.startTime);
      const finishes = entry.endTime && entry.endTime > entry.startTime ? toMinutes(entry.endTime) : begins + 60;
      const travel = entry.travel ?? 0;
      return { from: begins - travel, until: finishes + travel, rest: entry.rest ? times.rest : BREAK };
    });
    if (inSchool) {
      const own = entries.filter((entry) => entry.rest);
      const begins = Math.min(toMinutes(times.schoolFrom), ...own.map((entry) => toMinutes(entry.startTime)));
      const finishes = Math.max(toMinutes(times.schoolTo), ...own.map((entry) => entry.endTime ? toMinutes(entry.endTime) : 0));
      blocked.push({ from: begins, until: finishes, rest: times.rest });
    }
    // Lunch and dinner go in the gap nearest their usual time. Before college, lunch is at school.
    const ownMeal = (pattern: RegExp) => entries.some((entry) => pattern.test(entry.title ?? ''));
    const keepFree = (name: Meal['name'] | null, wanted: number, earliest: number, latest: number, best: number) => {
      const gap = (length: number) => {
        let found = -1;
        for (let at = earliest; at + length <= latest; at += 5) {
          if (blocked.every((entry) => at + length <= entry.from || at >= entry.until) && (found < 0 || Math.abs(at - best) < Math.abs(found - best))) found = at;
        }
        return found;
      };
      for (const length of [...new Set([wanted, 60, 30, 20])].filter((value) => value > 0 && value <= wanted)) {
        const at = gap(length);
        if (at < 0) continue;
        blocked.push({ from: at, until: at + length, rest: 0 });
        if (name && (day !== today || at + length > toMinutes(now.time))) meals.push({ date, name, startTime: toTime(at), endTime: toTime(at + length) });
        return;
      }
    };
    if (times.lunch && !inSchool && !ownMeal(/\b(lunch|brunch)\b/iu)) keepFree('Lunch', times.lunch, 11 * 60, 15 * 60, 12 * 60);
    if (times.dinner && !ownMeal(/\b(dinner|supper)\b/iu)) keepFree('Dinner', times.dinner, 17 * 60, 20 * 60 + 30, level === 'college' ? 18 * 60 : 17 * 60 + 30);
    // Free time every day, best late in the evening, or earlier when the evening is taken.
    if (times.leisure) keepFree(null, times.leisure, inSchool ? toMinutes(times.schoolTo) : 12 * 60, end, end - times.leisure);
    let spans: [number, number][] = start < end ? [[start, end]] : [];
    for (const { from, until: over, rest } of blocked) {
      const until = over + rest;
      spans = spans.flatMap(([a, b]): [number, number][] => until <= a || from >= b ? [[a, b]] : [...(from > a ? [[a, from] as [number, number]] : []), ...(until < b ? [[until, b] as [number, number]] : [])]);
    }
    free.set(day, spans);
    const booked = reserved.filter((block) => block.date === date && !block.completed && block.startTime && block.endTime)
      .reduce((sum, block) => sum + Math.max(0, toMinutes(block.endTime) - toMinutes(block.startTime)), 0);
    // Sundays are lighter: half the usual amount.
    room.set(day, Math.max(0, (weekday === 0 ? Math.max(SHORTEST, Math.round(times.most / 10) * 5) : times.most) - booked));
  }

  const sessions: PlanSession[] = [];
  const took = new Map<string, number>();
  const skip = new Set(skipped);
  /** Puts one session of this work in the first free gap that day. False when there's none. */
  const place = (item: PlannerItem, day: number): boolean => {
    const date = dateAt(day);
    const need = left.get(item.id) ?? 0;
    // A last little bit joins the session rather than making one of a few minutes.
    const wanted = need <= times.session + SHORTEST ? need : times.session;
    const length = Math.min(Math.ceil(Math.max(wanted, SHORTEST) / 5) * 5, room.get(day) ?? 0);
    if (need <= 0 || length < SHORTEST) return false;
    const dueAt = item.dueDate === date && item.dueTime ? toMinutes(item.dueTime) : 24 * 60;
    const spans = free.get(day) ?? [];
    for (const [index, [from, until]] of spans.entries()) {
      const start = Math.ceil(from / 5) * 5;
      const last = Math.min(until, dueAt);
      if (last - start < length) continue;
      sessions.push({ key: `${item.id}|${date}|${toTime(start)}`, itemId: item.id, title: item.title, courseId: item.courseId, date, startTime: toTime(start), endTime: toTime(start + length), minutes: length });
      spans.splice(index, 1, ...(start + length + BREAK < until ? [[start + length + BREAK, until] as [number, number]] : []));
      room.set(day, (room.get(day) ?? 0) - length);
      left.set(item.id, need - length);
      took.set(`${item.id}|${date}`, (took.get(`${item.id}|${date}`) ?? 0) + 1);
      return true;
    }
    return false;
  };
  // Once around gives every piece of work at most one session a day, so study is spread out.
  // Later rounds add a second or third only to work that still needs it before it's due.
  for (let round = 1; round <= 6; round++) {
    for (const item of open) {
      const due = dayOf(item.dueDate);
      const late = due < today;
      // Finish the day before it's due when there's a day before; overdue work gets the next few days.
      const lastDay = late ? today + 2 : due > today ? due - 1 : due;
      for (let day = today; day <= Math.min(lastDay, today + PLAN_DAYS - 1); day++) {
        const spot = `${item.id}|${dateAt(day)}`;
        if (skip.has(spot) || (took.get(spot) ?? 0) >= round) continue;
        place(item, day);
        if ((left.get(item.id) ?? 0) <= 0) break;
      }
    }
  }
  return {
    sessions: sessions.sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)),
    short: open.filter((item) => (left.get(item.id) ?? 0) >= 20).map((item) => ({ item, minutes: left.get(item.id)! })),
    guessed, meals,
  };
}
