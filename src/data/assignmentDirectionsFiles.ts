import { readBlob } from './blobs';
import { getDb, notifyChanged } from './db';
import { hashFile, requestKeepFiles, storeMaterial } from './store';

/** Store the unmodified upload alongside the assignment, then link it without replacing its data. */
export async function attachAssignmentDirectionsFile(itemId: string, file: File): Promise<'attached' | 'already-attached'> {
  const db = await getDb();
  const item = await db.get('plannerItems', itemId);
  if (!item || item.type !== 'Assignment') throw new Error('This assignment no longer exists.');
  const { courseId } = item;
  if (courseId && (await db.get('courses', courseId))?.status !== 'active') {
    throw new Error('This assignment’s class is no longer active.');
  }

  const { signal } = new AbortController();
  const hash = await hashFile(file, signal, () => undefined);
  const matches = await db.getAllFromIndex('materials', 'hash', hash);
  // Reuse a copy in this class only. Never move or link to another class’s copy, and never
  // restore or reassign a file that the student already put away.
  const alreadyLinked = new Set(item.materialIds ?? []);
  const active = matches.filter((entry) => entry.courseId === courseId && entry.status === 'active' && entry.kind === 'upload')
    .sort((first, second) => Number(alreadyLinked.has(second.id)) - Number(alreadyLinked.has(first.id)));
  let existing: (typeof active)[number] | undefined;
  for (const candidate of active) {
    // Sync can know a file's metadata before its original has arrived on this device.
    // Check the bytes before deciding the selected original is redundant.
    const local = await readBlob(candidate.id).catch(() => undefined);
    if (local?.size !== file.size) continue;
    const localHash = await hashFile(local, signal, () => undefined).catch(() => undefined);
    if (localHash === hash) { existing = candidate; break; }
  }
  const material = existing ?? await storeMaterial(file, hash, { courseId, topicId: null }, signal, () => undefined);
  const tx = db.transaction(['plannerItems', 'materials'], 'readwrite');
  try {
    const items = tx.objectStore('plannerItems');
    const [current, saved] = await Promise.all([items.get(itemId), tx.objectStore('materials').get(material.id)]);
    if (!current || current.type !== 'Assignment' || current.courseId !== courseId || !saved || saved.status !== 'active' || saved.courseId !== courseId) {
      await tx.done;
      throw new Error('The assignment or file location changed. No link was made; look for the file in Library before retrying.');
    }
    if (current.materialIds?.includes(saved.id)) {
      await tx.done;
      return 'already-attached';
    }
    await items.put({
      ...current,
      materialIds: [...(current.materialIds ?? []), saved.id],
      updatedAt: Math.max(Date.now(), current.updatedAt + 1),
    });
    await tx.done;
    notifyChanged();
    // Follow the same best-effort storage protection as normal uploads.
    if (!existing) void requestKeepFiles().catch(() => undefined);
    return 'attached';
  } catch (error) {
    await tx.done.catch(() => undefined);
    throw error;
  }
}
