// The study plan made from the student's own data. The Study plan page and Today both use it,
// so the two never disagree about what is suggested.
import { getActiveAccount } from './account';
import { addDays } from './calendarRules';
import { classesOnDate, isSchoolDay } from './dayClasses';
import type { useSchool } from './schoolLevel';
import type { SpecialDay } from './specialDayRules';
import { buildStudyPlan, cleanStudyTimes, PLAN_DAYS, travelMinutes, type StudyTimes } from './studyPlanRules';
import type { Timetable } from './timetableRules';
import type { CalendarEvent, Course, PlannerItem } from './types';

// Kept per account and school level, so a new level starts from hours that suit it.
const who = () => getActiveAccount()?.uid ?? 'guest';
export const timesKey = (level: string) => `study-forge-study-times:${who()}:${level}`;
export const skippedKey = () => `study-forge-plan-skipped:${who()}`;
const read = (key: string): unknown => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } };

export const savedStudyTimes = (level: Parameters<typeof cleanStudyTimes>[1]) => cleanStudyTimes(read(timesKey(level)), level);

/** Sessions the student took out, without the ones whose day has passed. */
export const savedSkipped = (today: string) => {
  const saved = read(skippedKey());
  return Array.isArray(saved) ? saved.filter((entry): entry is string => typeof entry === 'string' && entry.slice(-10) >= today) : [];
};

export function planFor({ events, items, courses, timetable, specialDays, school, times, now, skipped }: {
  events: CalendarEvent[]; items: PlannerItem[]; courses: Course[]; timetable: Timetable | null | undefined; specialDays: SpecialDay[];
  school: ReturnType<typeof useSchool>; times: StudyTimes; now: { date: string; time: string }; skipped: string[];
}) {
  const { level } = school;
  const shown = events.filter((event) => !event.hidden);
  const days = Array.from({ length: PLAN_DAYS }, (_, index) => addDays(now.date, index));
  const data = { events: shown, items, courses, timetable, specialDays, school } as unknown as Parameters<typeof classesOnDate>[1];
  const classes = new Map(days.map((day) => [day, classesOnDate(day, data)]));
  const others = shown.filter((event) => event.kind !== 'Class' && event.kind !== 'No classes');
  const plan = buildStudyPlan({
    items, times, now, skipped, level,
    schoolDays: days.filter((date) => isSchoolDay(date, data)),
    busy: [...days.flatMap((date) => (classes.get(date) ?? []).map((entry) => ({ ...entry, date, rest: true, travel: travelMinutes({ ...entry, kind: 'Class' }, level) }))),
      ...others.filter((event) => !event.completed).map((event) => ({ ...event, travel: travelMinutes(event, level) }))],
    reserved: shown.filter((event) => event.kind === 'Study block' && (event.completed || event.date >= now.date)),
  });
  return { days, classes, others, plan };
}
