import { deletePlannerItem } from './planner';
import { getDb, notifyChanged } from './db';
import { deleteCourse, deleteMaterial } from './store';
import { deleteTrashEntry, listTrashEntries, moveToTrash, type TrashKind } from './trash';
import type { CalendarEvent } from './types';

/*
 * "Delete everything": a course and all that was made for it. Permanently deleting a course on its
 * own keeps the work (deleteCourse); this is the other choice, made only when the student picks it.
 */

const WORK = [
  ['materials', 'file', 'files'], ['notes', 'note', 'notes'], ['decks', 'flashcard deck', 'flashcard decks'],
  ['practiceSets', 'practice set', 'practice sets'], ['lessons', 'lesson', 'lessons'],
  ['plannerItems', 'assignment', 'assignments'], ['calendarEvents', 'calendar entry', 'calendar entries'],
  ['examResults', 'exam score', 'exam scores'],
] as const;

const TRASHED_AS: Record<TrashKind, (typeof WORK)[number][0]> = {
  note: 'notes', deck: 'decks', practiceSet: 'practiceSets', lesson: 'lessons', plannerItem: 'plannerItems',
};

type Filed = { id: string; courseId?: string | null };
const filedUnder = async (store: (typeof WORK)[number][0], courseId: string) =>
  ((await (await getDb()).getAll(store)) as Filed[]).filter((record) => record.courseId === courseId);

/** A file also added to another course is still in use there, so it isn't this course's to delete. */
async function ownFiles(courseId: string) {
  const links = await (await getDb()).getAll('resourceLinks');
  const shared = new Set(links.filter((link) => link.courseId !== courseId).map((link) => link.resourceId));
  return (await filedUnder('materials', courseId)).filter((file) => !shared.has(file.id));
}

/** Events copied from Google are the student's own appointments, so they are never deleted. */
const ownEvents = async (courseId: string) =>
  ((await filedUnder('calendarEvents', courseId)) as (Filed & { source?: string; hidden?: boolean })[]).filter((event) => event.source !== 'google');

/** The course's class meetings that could have been copied to Google Calendar. Read before deleting: afterwards they're gone. */
export async function courseClassTimes(courseId: string): Promise<CalendarEvent[]> {
  const events = await (await getDb()).getAll('calendarEvents');
  return events.filter((event) => event.courseId === courseId && event.source === 'schedule' && event.kind === 'Class' && Boolean(event.startTime));
}

/** What "Delete everything" would take, in words: "2 notes", "1 assignment". Includes what's already in Trash. */
export async function courseContents(courseId: string): Promise<string[]> {
  const trashed = (await listTrashEntries()).filter((entry) => entry.courseId === courseId);
  const lines: string[] = [];
  for (const [store, one, many] of WORK) {
    const live = store === 'materials' ? await ownFiles(courseId)
      : store === 'calendarEvents' ? (await ownEvents(courseId)).filter((event) => !event.hidden)
        : await filedUnder(store, courseId);
    const count = live.length + trashed.filter((entry) => TRASHED_AS[entry.kind] === store).length;
    if (count) lines.push(`${count} ${count === 1 ? one : many}`);
  }
  return lines;
}

/** Only called after the student chooses it. The course goes last, so a failure part-way can simply be tried again. */
export async function deleteCourseAndContents(courseId: string): Promise<void> {
  for (const file of await ownFiles(courseId)) await deleteMaterial(file.id);
  for (const [store, kind] of [['notes', 'note'], ['decks', 'deck'], ['practiceSets', 'practiceSet'], ['lessons', 'lesson']] as const) {
    for (const record of await filedUnder(store, courseId)) await moveToTrash(kind, record.id);
  }
  // Through the planner's own delete, so a calendar update doesn't bring a removed deadline back.
  for (const item of await filedUnder('plannerItems', courseId)) await deletePlannerItem(item.id);
  for (const entry of await listTrashEntries()) if (entry.courseId === courseId) await deleteTrashEntry(entry.id);

  const db = await getDb();
  for (const event of await ownEvents(courseId)) await db.delete('calendarEvents', event.id);
  for (const result of await filedUnder('examResults', courseId)) await db.delete('examResults', result.id);
  for (const key of await db.getAllKeysFromIndex('gradeCategories', 'courseId', courseId)) await db.delete('gradeCategories', key);
  for (const key of await db.getAllKeysFromIndex('resourceLinks', 'courseId', courseId)) await db.delete('resourceLinks', key);
  await deleteCourse(courseId);
  notifyChanged();
}
