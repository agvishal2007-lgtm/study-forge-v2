import { getDb, notifyChanged } from './db';
import { DEFAULT_TERM_KIND, getSchool } from './schoolLevel';
import type { TermKind } from './schoolLevelRules';
import { normalizedSemesterName } from './scheduleSemester';
import { oneTermPerName, statusFor, type Term, type TermStatus } from './termRules';

export * from './termRules';

/*
 * Where terms are kept. Each one is a single record in the same synced place Trash uses, so terms
 * follow a student between devices without a new collection, without a rules change, and without
 * costing anything more to run.
 *
 * A course still carries its term's name as text, exactly as before. Terms are matched to courses
 * by that name, so nothing already saved has to be rewritten and nothing can be orphaned by this.
 */
const PREFIX = 'term-';

export async function listTerms(): Promise<Term[]> {
  const all = (await (await getDb()).getAll('studyState')) as { id: string; value: unknown }[];
  return oneTermPerName(all
    .filter((record) => record.id.startsWith(PREFIX) && record.value && typeof record.value === 'object')
    .map((record) => record.value as Term)
    .filter((term) => typeof term.name === 'string' && term.name.trim().length > 0));
}

export async function saveTerm(term: Term): Promise<void> {
  const db = await getDb();
  const current = (await db.get('studyState', term.id)) as { updatedAt?: number } | undefined;
  const updatedAt = Math.max(Date.now(), (current?.updatedAt ?? 0) + 1);
  await db.put('studyState', { id: term.id, value: { ...term, updatedAt }, updatedAt });
  notifyChanged();
}

export async function createTerm(name: string, kind?: TermKind): Promise<Term> {
  const now = Date.now();
  const term: Term = {
    id: `${PREFIX}${crypto.randomUUID()}`,
    name: name.trim(),
    kind: kind ?? getSchool().termKind ?? DEFAULT_TERM_KIND.college,
    start: '',
    end: '',
    status: 'current',
    createdAt: now,
    updatedAt: now,
  };
  await saveTerm(term);
  return term;
}

/** Reuse a named semester (including older names on courses) without importing guessed dates. */
export async function ensureScheduleSemester(input: string): Promise<Term> {
  const db = await getDb();
  const tx = db.transaction(['studyState', 'courses'], 'readwrite');
  const state = tx.objectStore('studyState');
  const courses = tx.objectStore('courses');
  const name = input.trim().replace(/\s+/g, ' ');
  if (!name || name.length > 80) throw new Error('Enter a semester name of up to 80 characters.');
  const key = normalizedSemesterName(name);
  const [stored, courseRows] = await Promise.all([state.getAll(), courses.getAll()]);
  const prior = stored.filter(row => row.id.startsWith(PREFIX)).map(row => row.value as Term)
    .filter(term => typeof term?.name === 'string' && normalizedSemesterName(term.name) === key);
  const existing = prior.find(term => term.name === name) ?? (prior.length === 1 ? prior[0] : undefined);
  if (existing?.status === 'archived') throw new Error('That semester is archived. Choose another semester or take it back out first.');
  if (existing) { await tx.done; return existing; }
  if (prior.length) throw new Error('Choose the exact name of an existing semester.');
  const oldNames = [...new Set(courseRows.map(course => course.term.trim()).filter(term => term && normalizedSemesterName(term) === key))];
  const existingName = oldNames.find(term => term === name) ?? (oldNames.length === 1 ? oldNames[0] : undefined);
  if (!existingName && oldNames.length) throw new Error('Choose the exact name of an existing semester.');
  const now = Date.now();
  const term: Term = { id: PREFIX + crypto.randomUUID(), name: existingName ?? name, kind: 'semester', start: '', end: '',
    status: 'current', createdAt: now, updatedAt: now };
  await state.put({ id: term.id, value: term, updatedAt: now });
  await tx.done;
  notifyChanged();
  return term;
}

/** Archive exactly the reviewed active course folders and their semester record in one save. */
export async function archiveSemesterCourses(name: string, reviewedCourseIds: readonly string[]): Promise<number> {
  if (!name.trim() || reviewedCourseIds.length === 0) throw new Error('There are no semester courses to archive.');
  const tx = (await getDb()).transaction(['studyState', 'courses'], 'readwrite');
  const state = tx.objectStore('studyState');
  const courses = tx.objectStore('courses');
  const [stateRows, allCourses] = await Promise.all([state.getAll(), courses.getAll()]);
  const matching = allCourses.filter(course => course.term.trim() === name && !course.allYear && course.status === 'active');
  const reviewed = new Set(reviewedCourseIds);
  if (matching.length !== reviewed.size || matching.some(course => !reviewed.has(course.id))) {
    throw new Error('The courses in that semester changed. Review the current list before archiving.');
  }
  const now = Date.now();
  let termFound = false;
  for (const row of stateRows) {
    if (!row.id.startsWith(PREFIX)) continue;
    const term = row.value as Term;
    if (term?.name !== name) continue;
    const updatedAt = Math.max(now, (row.updatedAt ?? 0) + 1);
    await state.put({ id: row.id, value: { ...term, status: 'archived', updatedAt } satisfies Term, updatedAt });
    termFound = true;
  }
  if (!termFound) {
    const id = PREFIX + crypto.randomUUID();
    await state.put({ id, value: { id, name, kind: 'semester', start: '', end: '', status: 'archived', createdAt: now, updatedAt: now } satisfies Term, updatedAt: now });
  }
  for (const course of matching) {
    await courses.put({ ...course, status: 'archived', statusAt: now, updatedAt: Math.max(now, course.updatedAt + 1) });
  }
  await tx.done;
  notifyChanged();
  return matching.length;
}

/** Puts a term away, or takes it back out. Course statuses are never touched by this. */
export async function setTermStatus(id: string, status: TermStatus): Promise<void> {
  const record = (await (await getDb()).get('studyState', id)) as { value: Term } | undefined;
  if (!record) throw new Error('That term no longer exists.');
  await saveTerm({ ...record.value, status });
}

export async function deleteTerm(id: string): Promise<void> {
  await (await getDb()).delete('studyState', id);
  notifyChanged();
}

/**
 * Makes sure every term name already written on a course has a record, so a student who has been
 * using Study Forge for a year sees their old terms without entering anything again. Existing
 * records are left exactly as they are.
 *
 * Looking and adding are one save, so a page that runs this twice at once can't add a term twice.
 */
export async function termsForCourses(courses: readonly { term: string; status: string }[]): Promise<void> {
  const names = new Set(courses.map((course) => course.term.trim()).filter(Boolean));
  if (names.size === 0) return;
  const stillTaking = new Set(courses.filter((course) => course.status === 'active').map((course) => course.term.trim()));
  const tx = (await getDb()).transaction('studyState', 'readwrite');
  const known = new Set((await tx.store.getAll())
    .filter((row) => row.id.startsWith(PREFIX))
    .map((row) => (row.value as Term | undefined)?.name?.trim()));
  const now = Date.now();
  const missing = [...names].filter((name) => !known.has(name));
  for (const name of missing) {
    const id = PREFIX + crypto.randomUUID();
    // With no class still going in it, a term carried over from before is treated as finished.
    const term: Term = { id, name, kind: getSchool().termKind ?? DEFAULT_TERM_KIND.college, start: '', end: '',
      status: stillTaking.has(name) ? 'current' : 'past', createdAt: now, updatedAt: now };
    await tx.store.put({ id, value: term, updatedAt: now });
  }
  await tx.done;
  if (missing.length > 0) notifyChanged();
}

export const liveStatus = (term: Term, today: string) => statusFor(term, today);
