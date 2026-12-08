import { getActiveAccount } from './account';
import { readBlob } from './blobs';
import { getDb, notifyChanged } from './db';
import { kindOf } from './format';
import { noteLabel } from './notes';

const PREFIX = 'offline-pack:';
const names = new TextEncoder();
const bytesOf = (...parts: string[]) => parts.reduce((size, part) => size + names.encode(part).byteLength, 0);

export type PackKind = 'note' | 'deck' | 'file';
export type PackRef = { kind: PackKind; id: string; label: string };
export type PackItem = PackRef & { courseIds: string[]; bytes: number; link: string | null; problem?: string; audio?: boolean; drivePath?: string };
export type OfflinePack = { id: string; name: string; courseId: string; items: PackRef[]; updatedAt: number };
export const packKey = (item: Pick<PackRef, 'kind' | 'id'>) => item.kind + ':' + item.id;

export async function readOfflinePacks() {
  const db = await getDb();
  const saved = await db.getAll('meta', IDBKeyRange.bound(PREFIX, PREFIX + '\uffff'));
  return (saved as OfflinePack[]).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveOfflinePack(pack: OfflinePack) {
  const db = await getDb();
  await db.put('meta', { ...pack, name: pack.name.trim(), updatedAt: Date.now() }, PREFIX + pack.id);
  notifyChanged();
}

export async function deleteOfflinePack(id: string) {
  await (await getDb()).delete('meta', PREFIX + id);
  notifyChanged();
}

export async function packCatalog() {
  const db = await getDb();
  const [notes, decks, cards, files, courses, topics, links] = await Promise.all([
    db.getAll('notes'), db.getAll('decks'), db.getAll('cards'), db.getAll('materials'),
    db.getAll('courses'), db.getAll('topics'), db.getAll('resourceLinks'),
  ]);
  const binnedCourses = new Set(courses.filter(course => course.status === 'trashed').map(course => course.id));
  const binnedTopics = new Set(topics.filter(topic => topic.status === 'trashed').map(topic => topic.id));
  const binnedFiles = new Set(files.filter(file => file.status === 'trashed').map(file => file.id));
  const visible = (item: { courseId: string | null; topicId: string | null }) =>
    !binnedCourses.has(item.courseId ?? '') && !binnedTopics.has(item.topicId ?? '');
  const cardBytes = new Map<string, { bytes: number; count: number }>();
  for (const card of cards) {
    const old = cardBytes.get(card.deckId) ?? { count: 0, bytes: 0 };
    cardBytes.set(card.deckId, { count: old.count + 1, bytes: old.bytes + bytesOf(card.front, card.back) });
  }
  const alsoFiled = new Map<string, string[]>();
  for (const link of links.filter(visible)) {
    const ids = alsoFiled.get(link.resourceId) ?? [];
    ids.push(link.courseId);
    alsoFiled.set(link.resourceId, ids);
  }
  const signedIn = Boolean(getActiveAccount());
  const items: PackItem[] = [
    ...notes.filter(note => !note.recordingId && visible(note) && !binnedFiles.has(note.materialId ?? '')).map((note): PackItem => ({
      kind: 'note', id: note.id, label: noteLabel(note), courseIds: note.courseId ? [note.courseId] : [],
      bytes: bytesOf(note.title, note.body, note.quote ?? ''), link: '/notes/' + encodeURIComponent(note.id),
    })),
    ...decks.filter(visible).map((deck): PackItem => {
      const size = cardBytes.get(deck.id);
      return {
        kind: 'deck', id: deck.id, label: deck.name || 'Untitled deck', courseIds: deck.courseId ? [deck.courseId] : [],
        bytes: size ? size.bytes + bytesOf(deck.name) : 0, link: size ? '/cards/' + encodeURIComponent(deck.id) : null,
        ...(size ? {} : { problem: 'No flashcards in this deck yet.' }),
      };
    }),
    ...files.filter(file => file.status !== 'trashed' && visible(file)).map((file): PackItem => ({
      kind: 'file', id: file.id, label: file.name,
      courseIds: [...(file.courseId ? [file.courseId] : []), ...(alsoFiled.get(file.id) ?? [])],
      // A file is not ready merely because its name and size are listed in the library.
      bytes: file.size, link: file.kind === 'link' ? null : '/files/' + encodeURIComponent(file.id),
      ...(file.kind !== 'link' && signedIn && file.driveFileId ? { drivePath: '/files/' + encodeURIComponent(file.id) } : {}),
      audio: file.kind !== 'link' && kindOf(file) === 'audio',
      ...(file.kind === 'link' ? { problem: 'Web link only. Save a copy to use it offline.' } : {}),
    })),
  ];
  return {
    courses: courses.filter(course => course.status !== 'trashed').sort((a, b) => a.name.localeCompare(b.name)),
    items: items.sort((a, b) => a.label.localeCompare(b.label)),
  };
}

/** Verify saved bytes without reading the entire file or fetching anything from the network. */
export async function localPackItems(items: PackItem[]): Promise<PackItem[]> {
  const result: PackItem[] = [];
  // Don't open hundreds of handles at once on a phone.
  for (let start = 0; start < items.length; start += 8) {
    result.push(...await Promise.all(items.slice(start, start + 8).map(async item => {
      if (item.kind !== 'file' || !item.link) return item;
      try {
        const blob = await readBlob(item.id);
        if (blob && blob.size === item.bytes) return item;
        if (blob) return { ...item, link: null, drivePath: undefined, problem: 'The local file has the wrong size. Import a complete copy.' };
      } catch {
        return { ...item, link: null, drivePath: undefined, problem: 'This browser could not read the local copy.' };
      }
      return { ...item, link: null, problem: 'No complete copy on this device. Download or import it first.' };
    })));
  }
  return result;
}

export function resolvePack(refs: PackRef[], items: Map<string, PackItem>): PackItem[] {
  return refs.map(ref => items.get(packKey(ref)) ?? {
    ...ref, courseIds: [], bytes: 0, link: null, problem: 'No longer available here. Check Trash or your other devices.',
  });
}
