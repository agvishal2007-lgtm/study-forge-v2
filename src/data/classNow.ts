import { listCalendarEvents } from './calendar';
import { classesOnDate, classMeetingAt } from './dayClasses';
import { localNow } from './plannerRules';
import { getSchool } from './schoolLevel';
import { listSpecialDays } from './specialDays';
import { listCourses } from './store';
import { getTimetable } from './timetable';

/** The course whose class is on right now, from the student's own schedule. Null outside class. */
export async function courseMeetingNow(): Promise<string | null> {
  const [events, timetable, specialDays, courses] = await Promise.all([listCalendarEvents(), getTimetable(), listSpecialDays(), listCourses()]);
  const now = localNow();
  const active = courses.filter((course) => course.status === 'active');
  const on = classMeetingAt(classesOnDate(now.date, { events, timetable, specialDays, courses: active, school: getSchool() })
    .filter((entry) => active.some((course) => course.id === entry.courseId)), now.time);
  return on?.courseId ?? null;
}
