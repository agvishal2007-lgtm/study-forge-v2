import { validLectureSlide, type LectureSlide } from './lectureSlides';
import { getDb, notifyChanged } from './db';
import type { LectureMark, Note } from './types';
import { plainNote } from './noteFormat';
import { moveToTrash } from './trash';

/** Thrown when another tab changed a note, so neither version is silently lost. */
export class NoteConflict extends Error {
  constructor(public current: Note) {
    super('This note changed in another tab.');
  }
}

export async function listNotes(): Promise<Note[]> {
  const notes = await (await getDb()).getAll('notes');
  return notes.sort((a, b) => b.updatedAt - a.updatedAt);
}

export const getNote = async (id: string) => (await getDb()).get('notes', id);

/**
 * Saves a note and returns its new version time. `expected` is the version this editor last
 * saw: null means a new note, and 'force' means the student chose to replace the other version.
 */
export async function saveNote(
  note: Omit<Note, 'createdAt' | 'updatedAt'> & { createdAt?: number },
  expected: number | null | 'force',
): Promise<number> {
  const tx = (await getDb()).transaction('notes', 'readwrite');
  const current = await tx.store.get(note.id);
  if (current && expected !== 'force' && current.updatedAt !== expected) {
    await tx.done;
    throw new NoteConflict(current);
  }
  const updatedAt = Math.max(Date.now(), (current?.updatedAt ?? 0) + 1);
  // Anything the editor doesn't show (a page or a moment it's tied to) is kept as it was.
  await tx.store.put({ ...current, ...note, createdAt: current?.createdAt ?? note.createdAt ?? updatedAt, updatedAt });
  await tx.done;
  notifyChanged();
  return updatedAt;
}

const openEditors = new Map<string, () => Promise<void>>();

/** An open editor says how to save what's been typed so far. Its last save still counts after it closes. */
export function registerNoteEditor(id: string, save: () => Promise<void>): () => void {
  openEditors.set(id, save);
  return () => {
    if (openEditors.get(id) !== save) return;
    const last = save();
    const closing = () => last;
    openEditors.set(id, closing);
    void last.finally(() => { if (openEditors.get(id) === closing) openEditors.delete(id); });
  };
}

/** Saves anything just typed in this note's open editor, and waits until it's stored. */
export const settleNote = (id: string): Promise<void> => openEditors.get(id)?.() ?? Promise.resolve();

/**
 * Attaches a lecture's general note to its recording, changing nothing else about it.
 * False when there is no note, or it was left empty.
 */
export async function attachLectureNote(id: string, materialId: string, where?: { courseId: string | null; topicId: string | null }): Promise<boolean> {
  await settleNote(id);
  const tx = (await getDb()).transaction('notes', 'readwrite');
  const note = await tx.store.get(id);
  const written = Boolean(note && (note.body.trim() || note.title.trim()));
  // Filed during the lecture, after the note began? It follows the recording, unless it was filed by hand.
  if (note && written) await tx.store.put({ ...note, ...(where?.courseId && !note.courseId ? where : {}), materialId, updatedAt: Math.max(Date.now(), note.updatedAt + 1) });
  await tx.done;
  if (written) notifyChanged();
  return written;
}

/** Moves the note to Trash, where it can be restored. */
export const deleteNote = (id: string): Promise<void> => moveToTrash('note', id);

/** The text a list shows when a note has no title yet. */
export function noteLabel(note: Pick<Note, 'title' | 'body'>): string {
  // The first line's words, without marks like "# ", "• " or $...$.
  const firstLine = plainNote(note.body).split('\n').find((line) => line.trim());
  return note.title.trim() || firstLine?.trim().slice(0, 80) || 'Untitled note';
}

/** A note pinned to a moment of a recording. */
export async function addMomentNote(where: { materialId?: string | null; recordingId?: string | null; courseId: string | null; topicId: string | null }, atMs: number, quote = '', segmentId: string | null = null, lectureMark?: LectureMark, lectureSlide?: LectureSlide): Promise<Note> {
  if (lectureSlide && !validLectureSlide(lectureSlide)) throw new Error('Choose a valid page or slide.');
  const now = Date.now();
  const note: Note = {
    id: crypto.randomUUID(),
    title: '',
    body: '',
    courseId: where.courseId,
    topicId: where.topicId,
    materialId: where.materialId ?? null,
    recordingId: where.recordingId ?? null,
    atMs: Number.isFinite(atMs) ? Math.max(0, Math.round(atMs)) : 0,
    ...(lectureMark ? { lectureMark } : {}),
    ...(lectureSlide ? { lectureSlide } : {}),
    quote,
    segmentId,
    createdAt: now,
    updatedAt: now,
  };
  await (await getDb()).put('notes', note);
  notifyChanged();
  return note;
}

// Patch just the draft text in the same transaction that reads the current note. If recording
// finalization has already attached the note to its file, the attachment stays intact.
export async function saveMomentNoteBody(id: string, body: string): Promise<void> {
  const tx = (await getDb()).transaction('notes', 'readwrite');
  const note = await tx.store.get(id);
  if (note && typeof note.atMs === 'number' && note.body !== body) {
    await tx.store.put({ ...note, body, updatedAt: Math.max(Date.now(), note.updatedAt + 1) });
  }
  await tx.done;
  if (note && note.body !== body) notifyChanged();
}

export async function setLectureNoteReviewed(id: string, reviewed: boolean): Promise<void> {
  const tx = (await getDb()).transaction('notes', 'readwrite');
  const note = await tx.store.get(id);
  if (!note || (note.lectureMark !== 'question' && note.lectureMark !== 'review')) {
    await tx.done;
    throw new Error('That review note no longer exists.');
  }
  await tx.store.put({ ...note, lectureReviewed: reviewed, updatedAt: Math.max(Date.now(), note.updatedAt + 1) });
  await tx.done;
  notifyChanged();
}

/** When a recording is saved, its moment notes move over to it, keeping their times. */
export async function attachMomentNotes(recordingId: string, materialId: string, where?: { courseId: string | null; topicId: string | null }): Promise<number> {
  const db = await getDb();
  const tx = db.transaction('notes', 'readwrite');
  let moved = 0;
  for (const note of await tx.store.getAll()) {
    if (note.recordingId !== recordingId) continue;
    await tx.store.put({ ...note, ...(where ?? {}), materialId, recordingId: null, updatedAt: Math.max(Date.now(), note.updatedAt + 1) });
    moved += 1;
  }
  await tx.done;
  if (moved) notifyChanged();
  return moved;
}
