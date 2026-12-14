import { classClosures, noClassesOn, weekdayOf } from './calendarRules';
import { rotationDayOn, SCHOOL_WEEK, type SchoolChoice } from './schoolLevel';
import { withinScheduleBounds } from './scheduleBounds';
import { datesThatDontMoveTheCycle, slotsAfterSpecial, specialOn, type SpecialDay } from './specialDays';
import { classSlots, timetableUsed, type Timetable } from './timetable';
import type { CalendarEvent, Course } from './types';

export interface DayClass { key: string; title: string; courseId: string | null; startTime: string; endTime: string; to: string; location: string; online: boolean }

/**
 * The classes that really meet on a day, from the calendar and from a school timetable, with days
 * off, breaks and the A/B rotation already taken into account.
 */
export function classesOnDate(date: string, { events, timetable, specialDays, courses, school }: {
  events: CalendarEvent[]; timetable: Timetable | null; specialDays: SpecialDay[]; courses: Course[]; school: SchoolChoice;
}): DayClass[] {
  const special = specialOn(specialDays, date);
  if (special?.effect === 'no-classes' || noClassesOn(events, date).length > 0) return [];
  const listed: DayClass[] = events.filter((event) => event.date === date && event.kind === 'Class' && !event.hidden)
    .map((event) => ({ key: event.id, title: event.title, courseId: event.courseId, startTime: event.startTime, endTime: event.endTime, to: `/calendar/event/${encodeURIComponent(event.id)}`,
      location: event.location, online: !event.location && Boolean(event.details?.meeting?.url) }));
  const usesTable = school.level !== 'college' && timetable && timetableUsed(timetable)
    && !(timetable.referenceOnly && !timetable.bounds) && withinScheduleBounds(date, timetable.bounds);
  if (!usesTable) return listed;
  const day = school.rotation
    ? rotationDayOn(school.rotation, date, datesThatDontMoveTheCycle(specialDays, classClosures(events)))
    : SCHOOL_WEEK.includes(weekdayOf(date)) ? 0 : null;
  const slots = slotsAfterSpecial(classSlots(timetable, day, courses.map((course) => course.id)), special);
  const fromTable = slots.filter((slot) => !listed.some((event) => event.courseId === slot.courseId && event.startTime === (slot.time?.start ?? '')))
    .map((slot, index): DayClass => ({ key: `slot-${date}-${index}`, title: courses.find((course) => course.id === slot.courseId)?.name ?? slot.name, courseId: slot.courseId,
      startTime: slot.time?.start ?? '', endTime: slot.time?.end ?? '', to: `/courses/${encodeURIComponent(slot.courseId)}`, location: '', online: false }));
  return [...listed, ...fromTable];
}

/** Before college: a weekday with school on, unless it's marked as a day off. */
export function isSchoolDay(date: string, { events, specialDays, school }: { events: CalendarEvent[]; specialDays: SpecialDay[]; school: SchoolChoice }): boolean {
  return school.level !== 'college' && (school.rotation?.weekdays ?? SCHOOL_WEEK).includes(weekdayOf(date))
    && specialOn(specialDays, date)?.effect !== 'no-classes' && noClassesOn(events, date).length === 0;
}

const minutes = (time: string) => { const [hours, mins] = time.split(':').map(Number); return hours * 60 + mins; };
/** The class meeting right now, counting the ten minutes before it starts. Null outside class. */
export function classMeetingAt(classes: DayClass[], time: string): DayClass | null {
  const now = minutes(time);
  const on = classes.filter((entry) => entry.courseId && entry.startTime
    && now >= minutes(entry.startTime) - 10 && now < (entry.endTime ? minutes(entry.endTime) : minutes(entry.startTime) + 60));
  // Back to back classes overlap by those ten minutes; the one about to start is the one being opened for.
  return on.sort((a, b) => b.startTime.localeCompare(a.startTime))[0] ?? null;
}
