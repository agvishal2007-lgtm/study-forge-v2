import type { ImportedCheckpoint } from './studyImports';
import { logStudy } from './studyLog';
import { getDb, notifyChanged } from './db';
import { addReview, applyStudyAction, newProgress, restartProgress, type StudyAction } from './mastery';
import type { Checkpoint, CheckpointProgress, Lesson, Teaching } from './types';
import { moveToTrash } from './trash';

export const emptyTeaching = (): Teaching => ({ intro: '', meaning: '', why: '', parts: [], example: '', walkthrough: [], keyIdea: '' });

export async function listLessons(): Promise<Lesson[]> {
  const lessons = await (await getDb()).getAll('lessons');
  return lessons.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}

export const getLesson = async (id: string) => (await getDb()).get('lessons', id);

export async function createLesson(title: string, label: string, courseId: string | null): Promise<Lesson> {
  const db = await getDb();
  const now = Date.now();
  const lesson: Lesson = { id: crypto.randomUUID(), title: title.trim(), label: label.trim() || 'Lesson', courseId, order: now, createdAt: now };
  await db.put('lessons', lesson);
  notifyChanged();
  return lesson;
}

export async function saveLesson(lesson: Lesson): Promise<void> {
  await (await getDb()).put('lessons', lesson);
  notifyChanged();
}

/** Removes the lesson, its checkpoints, and their progress. Only called after the student confirms. */
export const deleteLesson = (id: string): Promise<void> => moveToTrash('lesson', id);

export async function listCheckpoints(): Promise<Checkpoint[]> {
  const checkpoints = await (await getDb()).getAll('checkpoints');
  return checkpoints.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}

export const getCheckpoint = async (id: string) => (await getDb()).get('checkpoints', id);

export async function saveCheckpoint(checkpoint: Checkpoint): Promise<void> {
  await (await getDb()).put('checkpoints', checkpoint);
  notifyChanged();
}

export async function deleteCheckpoint(id: string): Promise<void> {
  const tx = (await getDb()).transaction(['checkpoints', 'checkpointProgress'], 'readwrite');
  await tx.objectStore('checkpoints').delete(id);
  await tx.objectStore('checkpointProgress').delete(id);
  await tx.done;
  notifyChanged();
}

export async function listProgress(): Promise<Map<string, CheckpointProgress>> {
  const records = await (await getDb()).getAll('checkpointProgress');
  return new Map(records.map((record) => [record.checkpointId, record]));
}

export const getProgress = async (id: string) => (await getDb()).get('checkpointProgress', id);

/** Saves one action in a single transaction, so a double-click or reload can't count anything twice. */
export async function recordStudyAction(checkpoint: Checkpoint, action: StudyAction): Promise<CheckpointProgress> {
  const tx = (await getDb()).transaction('checkpointProgress', 'readwrite');
  const now = Date.now();
  const current = (await tx.store.get(checkpoint.id)) ?? newProgress(checkpoint.id, now);
  const next = applyStudyAction(checkpoint, current, action, now);
  await tx.store.put(next);
  await tx.done;
  if (action.type !== 'draft') {
    await logStudy('lessons');
    notifyChanged();
  }
  return next;
}

/**
 * Records that a checkpoint was practised again after being mastered.
 *
 * Written straight onto the progress record and nowhere else: a review changes when the student
 * last looked at this, and nothing about what they mastered.
 */
export async function saveReview(checkpointId: string, result: { answered: number; correct: number }): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('checkpointProgress', 'readwrite');
  const current = await tx.store.get(checkpointId);
  if (current) await tx.store.put(addReview(current, result, Date.now()));
  await tx.done;
  await logStudy('lessons');
  notifyChanged();
}

/**
 * Starts one checkpoint over, keeping what the earlier attempt showed.
 *
 * This used to delete the record, which meant a topic mastered in September and refreshed in
 * November had never been mastered at all. The work restarts; the evidence stays. The lesson, its
 * questions and everything else are untouched either way.
 */
export async function restartCheckpoint(checkpointId: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('checkpointProgress', 'readwrite');
  const current = await tx.store.get(checkpointId);
  if (current) await tx.store.put(restartProgress(current, Date.now()));
  await tx.done;
  notifyChanged();
}

export async function importLesson(title: string, courseId: string | null, checkpoints: ImportedCheckpoint[]): Promise<Lesson> {
  const tx = (await getDb()).transaction(['courses', 'lessons', 'checkpoints'], 'readwrite');
  if (courseId && !(await tx.objectStore('courses').getKey(courseId))) {
    await tx.done;
    throw new Error('Choose a course that still exists.');
  }
  const now = Date.now();
  const lesson: Lesson = { id: crypto.randomUUID(), title: title.trim(), label: 'Lesson', courseId, order: now, createdAt: now };
  await tx.objectStore('lessons').add(lesson);
  await Promise.all([...checkpoints.map((item, index) => tx.objectStore('checkpoints').add({
    id: crypto.randomUUID(), lessonId: lesson.id, title: item.title, order: index, createdAt: now,
    teaching: { ...emptyTeaching(), meaning: item.teaching, example: item.example },
    questions: item.questions.map((question) => ({ ...question, id: crypto.randomUUID(), kind: question.options.length ? 'multiple' : 'short', accepted: [], idea: item.title })),
    explainPrompt: item.explainPrompt, keyPoints: item.keyPoints, reteach: [], sourceNote: 'Imported lesson', materialId: null,
  })), tx.done]);
  notifyChanged();
  return lesson;
}
