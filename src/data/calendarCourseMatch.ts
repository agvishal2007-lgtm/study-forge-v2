/** Calendar labels identify a class; the actual course folder supplies its name and color. */
type HasCode = { id: string; code: string };
type CalendarText = { title: string; calendarName: string };
const identity = (value: string) => value.trim().toUpperCase().replace(/[\s-]+/g,'');
const collegeOrLocal = /^(?:[A-Z]{2,12}[\s-]?\d{2,4}[A-Z]?|\d{2}:[\dA-Z]{3}:\d{3}[A-Z]?|\d{5})$/i;
const ignore = /^(?:ROOM|BLDG|GRADE|PAGE|WEEK|YEAR|SECTION|STATUS|TIME)\s*[- ]?\d/i;

function calendarTag(title: string) {
  const raw = title.match(/\[([^\[\]]{1,60})\]\s*$/)?.[1]?.trim();
  if (!raw) return '';
  const withoutTerm = raw.replace(/^\d{4,6}-\s*/, '');
  const withoutSection = withoutTerm.replace(/(?:\s+section\s*|-)\d{1,3}[A-Z]?$/i, '').trim();
  const code = [withoutSection, withoutTerm].find(value => collegeOrLocal.test(value) && !ignore.test(value));
  return code ? identity(code) : '';
}

export function calendarCourseKeys(item: CalendarText): string[] {
  const tag = calendarTag(item.title);
  if (tag) return [tag]; // Canvas' own final tag is stronger than a course mentioned in assignment prose.
  const found = new Set<string>();
  for (const source of [item.title, item.calendarName]) {
    if (/^\d{5}$/.test(source.trim()) && source === item.calendarName) found.add(identity(source));
    const matches = source.matchAll(/\b(?:\d{2}:[A-Z\d]{3}:\d{3}[A-Z]?|[A-Z]{2,8}[\s-]?\d{2,4}[A-Z]?)\b/g);
    for (const match of matches) if (!ignore.test(match[0])) found.add(identity(match[0]));
  }
  return [...found];
}

/** Exact, unambiguous code match only; duplicate sections or multiple codes require review. */
export function matchCalendarCourse<T extends HasCode>(item: CalendarText, courses: T[]): T | undefined {
  const keys = calendarCourseKeys(item);
  if (keys.length !== 1) return undefined;
  const matches = courses.filter(c => c.code && identity(c.code) === keys[0]);
  return matches.length === 1 ? matches[0] : undefined;
}

export function assignmentCourseChoiceKey(item: CalendarText & { calendarId: string }) {
  const keys = calendarCourseKeys(item);
  return keys.length === 1 ? `course-code:${encodeURIComponent(item.calendarId)}:${keys[0]}` : '';
}
