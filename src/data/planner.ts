import { getDb, notifyChanged } from './db';
import { localNow } from './plannerRules';
import { syllabusKey, type SyllabusItem } from './syllabusRules';
import { cleanSteps } from './stepRules';
import { moveToTrash } from './trash';
import { recordUndo, snapshotOf } from './undo';
import type { PlannerItem, PlannerStatus, PlannerStep } from './types';

export async function listPlannerItems(): Promise<PlannerItem[]> {
  return (await getDb()).getAll('plannerItems');
}

export const getPlannerItem = async (id: string) => (await getDb()).get('plannerItems', id);

export async function savePlannerItem(item: Omit<PlannerItem, 'createdAt' | 'updatedAt'> & { createdAt?: number }): Promise<void> {
  const db = await getDb();
  const current = await db.get('plannerItems', item.id);
  const updatedAt = Math.max(Date.now(), (current?.updatedAt ?? 0) + 1);
  // Anything the form doesn't show (where it came from in Google Calendar, a pin) is kept as it was,
  // so editing a Google deadline never cuts its link and a later delete is still remembered.
  await db.put('plannerItems', { ...current, ...item, createdAt: current?.createdAt ?? item.createdAt ?? updatedAt, updatedAt });
  notifyChanged();
}

/** Import as one transaction, including duplicate and course checks against the latest data. */
export async function importSyllabusItems(courseId: string, items: SyllabusItem[]): Promise<void> {
  const tx = (await getDb()).transaction(['courses', 'plannerItems'], 'readwrite');
  const planner = tx.objectStore('plannerItems');
  const [course, existing] = await Promise.all([tx.objectStore('courses').get(courseId), planner.getAll()]);
  const seen = new Set(existing.filter((item) => item.courseId === courseId).map(syllabusKey));
  if (!course || items.some((item) => seen.has(syllabusKey(item)))) {
    await tx.done;
    throw new Error(!course ? 'Choose a course that still exists.' : 'The planner changed. Review the remaining rows and try again.');
  }
  const now = Date.now();
  await Promise.all([
    ...items.map((item) => planner.add({
      ...item, id: crypto.randomUUID(), courseId, dueTime: '', status: 'Not Started', priority: 'Normal',
      estimateHours: null, earnedPoints: null, categoryId: null, details: '', createdAt: now, updatedAt: now,
    })),
    tx.done,
  ]);
  notifyChanged();
}

/**
 * Takes a task off the student's list, or puts it back, without touching anything else about it.
 * Its course, its date, its history and its place on the calendar are all unchanged — it simply
 * isn't in the way. Work that arrived from a calendar stays hidden rather than coming back on the
 * next update, which is the point of hiding rather than deleting.
 */
export async function setPlannerHidden(id: string, hidden: boolean): Promise<void> {
  const db = await getDb();
  const item = await db.get('plannerItems', id);
  if (!item) return;
  await db.put('plannerItems', { ...item, hiddenFromList: hidden || undefined, updatedAt: Math.max(Date.now(), item.updatedAt + 1) });
  notifyChanged();
}

export async function setPlannerStatus(id: string, status: PlannerStatus): Promise<void> {
  const tx = (await getDb()).transaction('plannerItems', 'readwrite');
  const item = await tx.store.get(id);
  if (!item) throw new Error('This item no longer exists.');
  await tx.store.put({ ...item, status, updatedAt: Math.max(Date.now(), item.updatedAt + 1) });
  await tx.done;
  notifyChanged();
}

/** Done, from a list where the item disappears straight away, so a mis-tap can be put back. */
export async function markPlannerDone(id: string): Promise<void> {
  const before = await snapshotOf('plannerItems', id);
  await setPlannerStatus(id, 'Completed');
  const after = await snapshotOf('plannerItems', id);
  if (before && after) recordUndo(`Marked “${String(after.title)}” done`, [{ store: 'plannerItems', id, before, after }]);
}

/** Moves it to Trash. If it came from a connected calendar, that's remembered so an update doesn't add it back. */
export async function deletePlannerItem(id: string): Promise<void> {
  const item = await (await getDb()).get('plannerItems', id);
  await moveToTrash('plannerItem', id);
  const tx = (await getDb()).transaction(['calendarEvents'], 'readwrite');
  if (item?.sourceId) {
    // It came from a connected calendar, so this is remembered or the next update would add it back.
    const now = Date.now();
    await tx.objectStore('calendarEvents').put({
      id: `removed-${id}`, title: item.title, courseId: null, kind: 'Event', date: item.dueDate || localNow().date, startTime: '', endTime: '', location: '', whatToDo: '', priority: 'Normal',
      completed: true, seriesId: '', plannerItemId: null, source: 'manual', sourceCalendar: '', hidden: true, createdAt: now, updatedAt: now,
    });
  }
  await tx.done;
  notifyChanged();
}

/** Saves an item's own steps. Only the steps change; its due date, status and everything else stay as they are. */
export async function savePlannerSteps(id: string, steps: PlannerStep[]): Promise<void> {
  const tx = (await getDb()).transaction('plannerItems', 'readwrite');
  const item = await tx.store.get(id);
  if (!item) throw new Error('This item no longer exists.');
  await tx.store.put({ ...item, steps: cleanSteps(steps), updatedAt: Math.max(Date.now(), item.updatedAt + 1) });
  await tx.done;
  notifyChanged();
}
