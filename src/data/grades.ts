import { getDb, notifyChanged } from './db';
import { gradeWeightKey } from './syllabusGrading';
import type { GradeCategory } from './types';

/** Grading categories, as the student copies them from their syllabus. */

export const listGradeCategories = async (courseId: string): Promise<GradeCategory[]> =>
  (await (await getDb()).getAllFromIndex('gradeCategories', 'courseId', courseId))
    .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt);

export const listAllGradeCategories = async (): Promise<GradeCategory[]> => (await getDb()).getAll('gradeCategories');

export async function addGradeCategory(courseId: string, name: string, weight: number): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) return;
  const db = await getDb();
  const now = Date.now();
  const count = (await db.getAllFromIndex('gradeCategories', 'courseId', courseId)).length;
  await db.put('gradeCategories', {
    id: crypto.randomUUID(),
    courseId,
    name: trimmed,
    weight: Number.isFinite(weight) && weight >= 0 ? weight : 0,
    position: count,
    createdAt: now,
    updatedAt: now,
  });
  notifyChanged();
}

export async function updateGradeCategory(id: string, changes: { name?: string; weight?: number }): Promise<void> {
  const db = await getDb();
  const category = await db.get('gradeCategories', id);
  if (!category) return;
  const name = changes.name === undefined ? category.name : changes.name.trim();
  if (!name) return;
  const weight = changes.weight === undefined ? category.weight : changes.weight;
  const now = Date.now();
  await db.put('gradeCategories', {
    ...category,
    name,
    weight: Number.isFinite(weight) && weight >= 0 ? weight : category.weight,
    updatedAt: Math.max(now, category.updatedAt + 1),
  });
  notifyChanged();
}

/** Removing a category never touches the work in it; that work simply stops counting towards one. */
export async function deleteGradeCategory(id: string): Promise<void> {
  const db = await getDb();
  const items = await db.getAll('plannerItems');
  for (const item of items.filter((entry) => entry.categoryId === id)) {
    await db.put('plannerItems', { ...item, categoryId: null, updatedAt: Math.max(Date.now(), item.updatedAt + 1) });
  }
  await db.delete('gradeCategories', id);
  notifyChanged();
}

/** Append this reviewed syllabus breakdown atomically; never modify existing categories or grades. */
export async function appendSyllabusGradeWeights(courseId: string, rows: readonly { name: string; weight: number }[]): Promise<number> {
  if (!rows.length || rows.length > 30) throw new Error('Choose grading categories to add.');
  const cleaned = rows.map(row => ({ name: row.name.trim(), weight: row.weight }));
  const keys = cleaned.map(row => gradeWeightKey(row.name));
  if (new Set(keys).size !== keys.length || cleaned.some(row => !row.name || row.name.length > 75 || !Number.isFinite(row.weight) || row.weight <= 0 || row.weight > 100)) {
    throw new Error('Use distinct names and positive percentage weights.');
  }
  const db = await getDb();
  const tx = db.transaction(['courses', 'gradeCategories'], 'readwrite');
  const categories = tx.objectStore('gradeCategories');
  const course = await tx.objectStore('courses').get(courseId);
  const existing = await categories.index('courseId').getAll(courseId);
  if (course?.status !== 'active') throw new Error('Choose an active course first.');
  const found = new Set(existing.map(row => gradeWeightKey(row.name)));
  if (keys.some(key => found.has(key))) throw new Error('One of these categories already exists. Existing categories were not changed.');
  const total = [...existing, ...cleaned].reduce((sum, row) => sum + row.weight, 0);
  if (total > 100.0001) throw new Error('Together with existing categories, the weights would exceed 100%.');
  const now = Date.now();
  const start = existing.reduce((max, row) => Math.max(max, row.position + 1), 0);
  for (const [i, row] of cleaned.entries()) {
    await categories.put({ ...row, id: crypto.randomUUID(), courseId, position: start + i, createdAt: now, updatedAt: now });
  }
  await tx.done;
  notifyChanged();
  return cleaned.length;
}
