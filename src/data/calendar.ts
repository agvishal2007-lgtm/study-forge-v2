import { assignmentCourseChoiceKey, matchCalendarCourse } from './calendarCourseMatch';
import { getDisplayPrefs } from './displayPrefs';
import { noteImportedCourses } from './importReview';
import { getDb, notifyChanged } from './db';
import { cleanTitle, fromCanvas, guessDestination, guessPlannerType, matchCourse, stableId, type Destination, type GoogleItem } from './calendarRules';
import { matchingSemesterCourses } from './scheduleSemester';
import { createCourse, listCourses } from './store';
import { PROVIDER_ACTION } from './eventDetails';

/**
 * A deadline's notes: the description as readable text, then every link it carried, including
 * ones that were only behind a word like "here", so nothing from Google is lost on the way in.
 */
function deadlineNotes(item: GoogleItem): string {
  const { notes, meeting, otherMeetings, links, attachments } = item.details;
  const extra = [
    ...[meeting, ...otherMeetings].flatMap((found) => (found && !notes.includes(found.url) ? [`${PROVIDER_ACTION[found.provider]}: ${found.url}`] : [])),
    ...links.filter((link) => !notes.includes(link.url)).map((link) => `${link.label}: ${link.url}`),
    ...attachments.map((file) => `Attachment, ${file.title}: ${file.url}`),
  ];
  return [notes, ...extra].filter(Boolean).join('\n');
}
import { cleanMeetingUrl, withMeetingLink } from './scheduleLinks';
import type { CalendarEvent, CalendarKind, Course, PlannerItem } from './types';

/** A course in Trash takes its classes off every screen; restoring it brings them back.
    Events copied from Google are the student's own appointments, so those always stay. */
export const listCalendarEvents = async (): Promise<CalendarEvent[]> => {
  const db = await getDb();
  const [events, courses] = await Promise.all([db.getAll('calendarEvents'), db.getAll('courses')]);
  const trashed = new Set(courses.filter((course) => course.status === 'trashed').map((course) => course.id));
  return events.filter((event) => event.source === 'google' || !event.courseId || !trashed.has(event.courseId));
};
export const getCalendarEvent = async (id: string) => (await getDb()).get('calendarEvents', id);

const later = (previous?: number) => Math.max(Date.now(), (previous ?? 0) + 1);

export async function saveCalendarEvents(events: (Omit<CalendarEvent, 'createdAt' | 'updatedAt'> & { createdAt?: number })[]): Promise<void> {
  const tx = (await getDb()).transaction('calendarEvents', 'readwrite');
  for (const event of events) {
    const current = await tx.store.get(event.id);
    const updatedAt = later(current?.updatedAt);
    await tx.store.put({ ...event, createdAt: current?.createdAt ?? event.createdAt ?? updatedAt, updatedAt });
  }
  await tx.done;
  notifyChanged();
}

export async function setEventCompleted(id: string, completed: boolean): Promise<void> {
  const tx = (await getDb()).transaction('calendarEvents', 'readwrite');
  const event = await tx.store.get(id);
  if (!event) throw new Error('This item no longer exists.');
  await tx.store.put({ ...event, completed, updatedAt: later(event.updatedAt) });
  await tx.done;
  notifyChanged();
}

/** Update only the link for the selected saved classes, preserving their dates and all other settings. */
export async function saveClassMeetingLinks(ids: string[], input: string): Promise<CalendarEvent[]> {
  const link = cleanMeetingUrl(input);
  if (input.trim() && !link) throw new Error('Paste an HTTPS meeting link.');
  const tx = (await getDb()).transaction('calendarEvents', 'readwrite');
  const selected: CalendarEvent[] = [];
  for (const id of new Set(ids)) {
    const item = await tx.store.get(id);
    if (!item || item.hidden || item.kind !== 'Class' || item.source === 'google') {
      tx.abort();
      await tx.done.catch(() => undefined);
      throw new Error('A selected class changed. Reopen the meeting links page and check the selection.');
    }
    selected.push(item);
  }
  const updated = selected.map(item => ({ ...item, details: withMeetingLink(item.details, item.location, link), meetingLinkOverride: true as const, updatedAt: later(item.updatedAt) }));
  for (const item of updated) await tx.store.put(item);
  await tx.done;
  notifyChanged();
  return updated;
}

/** Save the course default and refresh upcoming meetings in the same local transaction. */
export async function saveCourseMeetingLink(courseId: string, input: string, fromDate: string) {
  const link = cleanMeetingUrl(input);
  if (input.trim() && !link) throw new Error('Paste an HTTPS meeting link.');
  const tx = (await getDb()).transaction(['courses', 'calendarEvents'], 'readwrite');
  const courses = tx.objectStore('courses');
  const course = await courses.get(courseId);
  if (!course || course.status !== 'active') {
    tx.abort();
    await tx.done.catch(() => undefined);
    throw new Error('This course is no longer active. Choose an active course and try again.');
  }
  const { defaultMeetingUrl, ...unchanged } = course;
  await courses.put({ ...unchanged, ...(link ? { defaultMeetingUrl: link } : {}), updatedAt: later(course.updatedAt) });
  const store = tx.objectStore('calendarEvents');
  const updated: CalendarEvent[] = [];
  let overrides = 0;
  for (const item of await store.getAll()) {
    if (item.courseId !== courseId || item.hidden || item.kind !== 'Class' || item.source === 'google' || item.date < fromDate) continue;
    if (item.meetingLinkOverride) { overrides++; continue; }
    if (!link && item.details?.meeting?.url !== defaultMeetingUrl) continue;
    const next = { ...item, details: withMeetingLink(item.details, item.location, link), updatedAt: later(item.updatedAt) };
    await store.put(next);
    updated.push(next);
  }
  await tx.done;
  notifyChanged();
  return { events: updated, overrides };
}

/**
 * Moves one of the student's own missed study blocks to another day, keeping its times. Classes,
 * appointments, anything from Google or a school schedule, and deadlines are never moved here.
 */
export async function moveStudyBlock(id: string, date: string): Promise<void> {
  const tx = (await getDb()).transaction('calendarEvents', 'readwrite');
  const event = await tx.store.get(id);
  if (!event) throw new Error('This study block no longer exists.');
  if (event.kind !== 'Study block' || event.source !== 'manual') throw new Error('Only your own study blocks can be moved here.');
  await tx.store.put({ ...event, date, completed: false, updatedAt: later(event.updatedAt) });
  await tx.done;
  notifyChanged();
}

/** Something from Google is hidden rather than deleted, or getting the latest would bring it right back. */
export async function removeCalendarEvents(ids: string[]): Promise<void> {
  const tx = (await getDb()).transaction('calendarEvents', 'readwrite');
  for (const id of ids) {
    const event = await tx.store.get(id);
    if (!event) continue;
    if (event.source === 'google') await tx.store.put({ ...event, hidden: true, updatedAt: later(event.updatedAt) });
    else await tx.store.delete(id);
  }
  await tx.done;
  notifyChanged();
}

/**
 * Finds a course by its code, or adds it.
 *
 * A course this creates is noted for review, because its name came from a school's calendar and is
 * often a code rather than anything a student would choose. Matching on the code means a course the
 * student has already renamed is reused, so their name is never overwritten by a later refresh.
 */
export async function courseForCode(code: string, name: string, semester?: string): Promise<Course> {
  const active = await listCourses();
  if (semester === undefined) {
    const found = matchCourse(code, active);
    if (found) return found;
  } else {
    const found = matchingSemesterCourses(active.filter(course => course.term.trim() === semester && !course.allYear), code, name);
    if (found.length > 1) throw new Error('More than one course matches in this semester. Choose its folder in the preview.');
    if (found.length === 1) return found[0];
  }
  const made = await createCourse(name || code, code, semester);
  await noteImportedCourses([made.id]);
  return made;
}

/* The class schedule */
export interface NewClass {
  title: string;
  courseId: string | null;
  days: number[];
  startTime: string;
  endTime: string;
  location: string;
  dates: string[];
  seriesPattern?: string;
  section?: string;
  meetingUrl?: string;
}

/** Saving the same class again updates it. A meeting Google already brought in isn't added twice. */
export async function saveClasses(classes: NewClass[]): Promise<{ added: number; updated: number; alreadyThere: number; exportClasses: NewClass[] }> {
  const tx = (await getDb()).transaction(['courses', 'calendarEvents'], 'readwrite');
  const events = tx.objectStore('calendarEvents');
  const courses = tx.objectStore('courses');
  const report = { added: 0, updated: 0, alreadyThere: 0, exportClasses: [] as NewClass[] };
  const all = await events.getAll();
  for (const item of classes) {
    const course = item.courseId ? await courses.get(item.courseId) : undefined;
    const courseLink = course?.status === 'active' ? cleanMeetingUrl(course.defaultMeetingUrl ?? '') : '';
    const explicitLink = cleanMeetingUrl(item.meetingUrl ?? '');
    const scope = course?.term.trim() ? [course.id] : [];
    const seriesId = stableId('class', ...scope, item.title, item.seriesPattern ?? item.days.join(), item.startTime);
    for (const date of item.dates) {
      if (item.courseId && all.some((event) => event.source === 'google' && !event.hidden && event.kind === 'Class' && event.date === date && event.startTime === item.startTime && event.courseId === item.courseId)) {
        report.alreadyThere += 1;
        continue;
      }
      const legacyId = stableId('class', item.title, date, item.startTime);
      const legacy = await events.get(legacyId);
      // Keep an old meeting for this very course, but never overwrite a meeting in another term.
      const id = legacy && legacy.courseId === item.courseId ? legacyId : stableId('class', ...scope, item.title, date, item.startTime);
      const current = id === legacyId ? legacy : await events.get(id);
      const sameCourse = current?.courseId === item.courseId;
      const inheritedLink = courseLink || (sameCourse ? current?.details?.meeting?.url ?? '' : '');
      const override = Boolean(explicitLink && courseLink && explicitLink !== courseLink) || (sameCourse && current?.meetingLinkOverride === true && !explicitLink);
      const link = explicitLink || (override ? current?.details?.meeting?.url ?? '' : inheritedLink);
      report.exportClasses.push({ ...item, dates: [date], meetingUrl: link || undefined });
      await events.put({
        id,
        title: item.title,
        courseId: item.courseId,
        kind: 'Class',
        date,
        startTime: item.startTime,
        endTime: item.endTime,
        location: item.location,
        ...(link || current?.details ? { details: withMeetingLink(current?.details, item.location, link) } : {}),
        ...(override ? { meetingLinkOverride: true } : {}),
        ...(item.section || current?.section ? { section:item.section || current?.section } : {}),
        whatToDo: current?.whatToDo ?? '',
        priority: current?.priority ?? 'Normal',
        completed: current?.completed ?? false,
        seriesId,
        plannerItemId: null,
        source: 'schedule',
        sourceCalendar: '',
        hidden: false,
        createdAt: current?.createdAt ?? Date.now(),
        updatedAt: later(current?.updatedAt),
      });
      if (current) report.updated += 1;
      else report.added += 1;
    }
  }
  await tx.done;
  notifyChanged();
  return report;
}

/* Google Calendar */
export interface CalendarChoice {
  destination: Destination;
  courseId: string | null;
  /** A connection preview changed the destination, but left course matching automatic. */
  autoMatchCourse?: true;
}

export interface GoogleConnection {
  calendars: { id: string; name: string }[];
  lastSync: number | null;
  /** What the student decided for each repeating event. */
  choices: Record<string, CalendarChoice>;
}

const CONNECTION_KEY = 'googleCalendar';

/*
 * The last connection we read, kept in memory so a tap can tell whether Google is connected
 * without waiting. Asking Google for permission has to happen inside the tap itself, and even the
 * moment it takes to read this from storage is long enough for a browser to decide the window
 * wasn't opened by the student and block it.
 */
let lastKnownConnection: GoogleConnection | null | undefined;

/** What we last read, straight away and without waiting. Undefined means we haven't looked yet. */
export const knownGoogleConnection = (): GoogleConnection | null | undefined => lastKnownConnection;

export const getGoogleConnection = async () => {
  const connection = (await (await getDb()).get('meta', CONNECTION_KEY)) as GoogleConnection | undefined;
  lastKnownConnection = connection ?? null;
  return connection;
};
export async function saveGoogleConnection(connection: GoogleConnection): Promise<void> {
  lastKnownConnection = connection;
  await (await getDb()).put('meta', connection, CONNECTION_KEY);
  notifyChanged();
}
export async function clearGoogleConnection(removeEvents: boolean): Promise<number> {
  lastKnownConnection = null;
  const db = await getDb();
  await db.delete('meta', CONNECTION_KEY);
  let removed = 0;
  if (removeEvents) {
    const tx = db.transaction('calendarEvents', 'readwrite');
    for (const event of await tx.store.getAll()) {
      if (event.source === 'google') {
        await tx.store.delete(event.id);
        if (!event.hidden) removed += 1;
      }
    }
    await tx.done;
  }
  notifyChanged();
  return removed;
}

export interface GoogleReport {
  added: number;
  updated: number;
  removed: number;
  deadlinesAdded: number;
  deadlinesUpdated: number;
}

/** The first guess for one repeating event, or what the student chose before. */
export function choiceFor(item: GoogleItem, choices: Record<string, CalendarChoice>, courses: Course[]): CalendarChoice {
  const saved = choices[item.seriesKey];
  const destination = saved?.destination ?? guessDestination(item);
  if (saved && !saved.autoMatchCourse) return saved;
  const key = assignmentCourseChoiceKey(item);
  const selected = key && choices[key]?.courseId;
  const courseId = (selected && courses.some(course => course.id === selected) ? selected : undefined)
    ?? matchCalendarCourse(item, courses)?.id ?? null;
  return { destination, courseId, autoMatchCourse: true };
}

/**
 * Brings in the latest from the chosen calendars. Items keep what the student changed: course, type, notes, and whether they're done.
 * A deadline that disappears from Google stays in the Planner, because the student may have started it.
 */
export async function applyGoogleItems(items: GoogleItem[], choices: Record<string, CalendarChoice>, window: { from: string; to: string }, today: string, calendarIds: string[]): Promise<GoogleReport> {
  const courses = await listCourses();
  const db = await getDb();
  const tx = db.transaction(['calendarEvents', 'plannerItems'], 'readwrite');
  const events = tx.objectStore('calendarEvents');
  const planner = tx.objectStore('plannerItems');
  const report: GoogleReport = { added: 0, updated: 0, removed: 0, deadlinesAdded: 0, deadlinesUpdated: 0 };
  const existing = await events.getAll();
  const seen = new Set<string>();

  for (const item of items) {
    const id = stableId('g', item.key);
    const plannerId = stableId('gd', item.key);
    if (item.cancelled) {
      const current = await events.get(id);
      if (current) {
        await events.delete(id);
        if (!current.hidden) report.removed += 1;
      }
      continue;
    }
    const choice = choiceFor(item, choices, courses);
    if (choice.destination === 'Skip') {
      const current = await events.get(id);
      if (current) {
        await events.delete(id);
        if (!current.hidden) report.removed += 1;
      }
      continue;
    }
    const title = cleanTitle(item.title);
    if (choice.destination === 'Deadline') {
      const current = await planner.get(plannerId);
      const removedBefore = await events.getKey(`removed-${plannerId}`);
      if (current) {
        if (current.title !== title || current.dueDate !== item.date || current.dueTime !== item.startTime) {
          await planner.put({ ...current, title, dueDate: item.date, dueTime: item.startTime, updatedAt: later(current.updatedAt) });
          report.deadlinesUpdated += 1;
        }
      } else if (!removedBefore && item.date >= today && getDisplayPrefs().autoWork === 'on') {
        // Older work isn't added, or the Planner would open with a wall of old overdue items.
        const now = Date.now();
        const added: PlannerItem = {
          id: plannerId,
          points: null,
          earnedPoints: null,
          categoryId: null,
          title,
          courseId: choice.courseId,
          type: guessPlannerType(title),
          dueDate: item.date,
          dueTime: item.startTime,
          status: 'Not Started',
          priority: 'Normal',
          estimateHours: null,
          details: deadlineNotes(item).slice(0, 4000),
          createdAt: now,
          updatedAt: now,
          sourceId: item.key,
        };
        await planner.put(added);
        report.deadlinesAdded += 1;
      }
      const current2 = await events.get(id);
      if (current2) await events.delete(id);
      continue;
    }
    const kind = choice.destination as CalendarKind;
    // A class already saved from the student's schedule isn't shown twice.
    const duplicate = choice.courseId && existing.some((event) => event.source === 'schedule' && event.kind === 'Class' && kind === 'Class' && event.date === item.date && event.startTime === item.startTime && event.courseId === choice.courseId);
    if (duplicate) continue;
    seen.add(id);
    const current = await events.get(id);
    const next: CalendarEvent = {
      id,
      title,
      courseId: current?.courseId ?? choice.courseId,
      kind: current?.kind ?? kind,
      date: item.date,
      startTime: item.startTime,
      endTime: item.endTime,
      location: item.location,
      whatToDo: current?.whatToDo ?? '',
      priority: current?.priority ?? (fromCanvas(item) ? 'High' : 'Normal'),
      completed: current?.completed ?? false,
      seriesId: item.repeats ? stableId('gs', item.seriesKey) : '',
      plannerItemId: current?.plannerItemId ?? null,
      source: 'google',
      sourceCalendar: item.calendarId,
      hidden: current?.hidden ?? false,
      details: item.details,
      createdAt: current?.createdAt ?? Date.now(),
      updatedAt: current?.updatedAt ?? Date.now(),
    };
    // A new meeting link, description or attachment is a real change, just like a new time.
    const same = current
      && ['title', 'date', 'startTime', 'endTime', 'location'].every((field) => current[field as keyof CalendarEvent] === next[field as keyof CalendarEvent])
      && JSON.stringify(current.details ?? null) === JSON.stringify(next.details);
    if (!same) {
      await events.put({ ...next, updatedAt: later(current?.updatedAt) });
      if (current) report.updated += 1;
      else report.added += 1;
    }
  }

  // Gone from Google means it's no longer happening, so it goes here too.
  for (const event of existing) {
    if (event.source === 'google' && calendarIds.includes(event.sourceCalendar) && event.date >= window.from && event.date <= window.to && !seen.has(event.id) && (await events.getKey(event.id))) {
      await events.delete(event.id);
      if (!event.hidden) report.removed += 1;
    }
  }
  await tx.done;
  notifyChanged();
  return report;
}
