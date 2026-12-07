import { getDb, notifyChanged } from './db';

export type WritingKind = 'rubric' | 'claim' | 'revision';
export interface WritingEntry {
  id: string;
  kind: WritingKind;
  title: string;
  detail: string;
  location: string;
  done: boolean;
  createdAt: number;
}

const prefix = (noteId: string) => `writing:${noteId}:`;
export const writingEntryRange = (noteId: string) => IDBKeyRange.bound(prefix(noteId), `${prefix(noteId)}\uffff`);

export async function listWritingEntries(noteId: string): Promise<WritingEntry[]> {
  const db = await getDb();
  const records = await db.getAll('studyState', writingEntryRange(noteId));
  return records.map((record) => record.value as WritingEntry).sort((a, b) => b.createdAt - a.createdAt);
}

export async function addWritingEntry(noteId: string, entry: Omit<WritingEntry, 'id' | 'createdAt'>): Promise<void> {
  const tx = (await getDb()).transaction(['notes', 'studyState'], 'readwrite');
  if (!(await tx.objectStore('notes').getKey(noteId))) {
    await tx.done;
    throw new Error('Open a saved note to add writing records.');
  }
  const now = Date.now();
  const id = prefix(noteId) + crypto.randomUUID();
  await tx.objectStore('studyState').add({ id, value: { ...entry, id, createdAt: now }, updatedAt: now });
  await tx.done;
  notifyChanged();
}

export async function updateWritingEntry(id: string, changes: Partial<Pick<WritingEntry, 'title' | 'detail' | 'location' | 'done'>>): Promise<void> {
  const tx = (await getDb()).transaction('studyState', 'readwrite');
  const record = await tx.store.get(id);
  if (!record) {
    await tx.done;
    throw new Error('This entry is no longer available.');
  }
  await tx.store.put({ ...record, value: { ...record.value as WritingEntry, ...changes }, updatedAt: Math.max(Date.now(), record.updatedAt + 1) });
  await tx.done;
  notifyChanged();
}

export async function removeWritingEntry(id: string): Promise<void> {
  await (await getDb()).delete('studyState', id);
  notifyChanged();
}
