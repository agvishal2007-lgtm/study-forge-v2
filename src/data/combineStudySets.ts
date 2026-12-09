import { getDb, notifyChanged } from './db';
import { noteLabel } from './notes';
import { studySource } from './readingCards';

export type CombineKind = 'cards' | 'practice' | 'notes';
export function canCombineNote(note: { recordingId?: string | null; lectureSlide?: unknown }) {
  return !note.recordingId && !note.lectureSlide;
}

const byCreated = <T extends { createdAt: number }>(items: T[]) => items.sort((a, b) => a.createdAt - b.createdAt);

function commonCourse(items: { courseId: string | null }[]): string | null {
  const first = items[0]?.courseId ?? null;
  return items.every(item => item.courseId === first) ? first : null;
}

function allPresent<T>(items: (T | undefined)[]): T[] {
  if (items.some(item => item === undefined)) throw new Error('An original item was moved or removed. Check your selection and try again.');
  return items as T[];
}

/** Copies existing content in one transaction. Originals and their history stay untouched. */
export async function combineStudySets(kind: CombineKind, picks: string[], name: string): Promise<string> {
  const title = name.trim();
  const ids = [...new Set(picks)];
  if (ids.length < 2 || !title || title.length > 180) throw new Error('Choose at least two originals and enter a name up to 180 characters.');
  const db = await getDb();
  const id = crypto.randomUUID();
  const now = Date.now();
  let route: string;
  if (kind === 'cards') {
    const tx = db.transaction(['decks', 'cards'], 'readwrite');
    const decks = allPresent(await Promise.all(ids.map(key => tx.objectStore('decks').get(key))));
    const cardStore = tx.objectStore('cards');
    const groups = await Promise.all(decks.map(deck => cardStore.index('deckId').getAll(deck.id)));
    if (!groups.some(group => group.length > 0)) throw new Error('The selected decks have no cards yet.');
    await tx.objectStore('decks').add({ id, name: title, courseId: commonCourse(decks), topicId: null, createdAt: now, updatedAt: now });
    let offset = 0;
    for (const [index, cards] of groups.entries()) {
      const deckSource = studySource(decks[index].sourceUrl);
      for (const card of byCreated(cards)) {
        const sourceUrl = card.sourceUrl || deckSource;
        await cardStore.add({ ...card, id: crypto.randomUUID(), deckId: id, ...(sourceUrl ? { sourceUrl } : {}), createdAt: now + offset++, updatedAt: now });
      }
    }
    await tx.done;
    route = '/cards/' + id;
  } else if (kind === 'practice') {
    const tx = db.transaction(['practiceSets', 'practiceQuestions'], 'readwrite');
    const sets = allPresent(await Promise.all(ids.map(key => tx.objectStore('practiceSets').get(key))));
    const questionStore = tx.objectStore('practiceQuestions');
    const groups = await Promise.all(sets.map(set => questionStore.index('setId').getAll(set.id)));
    if (!groups.some(group => group.length > 0)) throw new Error('The selected sets have no questions yet.');
    await tx.objectStore('practiceSets').add({ id, name: title, courseId: commonCourse(sets), topicId: null, createdAt: now, updatedAt: now });
    let offset = 0;
    for (const questions of groups) {
      for (const question of byCreated(questions)) {
        await questionStore.add({ ...question, id: crypto.randomUUID(), setId: id, createdAt: now + offset++, updatedAt: now });
      }
    }
    await tx.done;
    route = '/practice/' + id;
  } else {
    const tx = db.transaction('notes', 'readwrite');
    const notes = allPresent(await Promise.all(ids.map(key => tx.store.get(key))));
    if (notes.some(note => !canCombineNote(note))) throw new Error('A selected note is part of a recording in progress or is a lecture slide.');
    if (!notes.some(note => note.body.trim())) throw new Error('The selected notes have no text yet.');
    const body = notes.map(note => {
      const heading = noteLabel(note).replace(/[\r\n]+/gu, ' ');
      const original = studySource('/notes/' + encodeURIComponent(note.id));
      // Keep the editor's note-level source links clickable after the original body moves into a section.
      const reading = studySource(/^Reading source: ([^\n]+)\n## Study excerpts(?:\n|$)/u.exec(note.body)?.[1]);
      const reverse = /^Study Forge (deck|practice): ([A-Za-z0-9_-]{1,128})(?:\r?\n|$)/u.exec(note.body);
      const set = reverse && studySource('/' + (reverse[1] === 'deck' ? 'cards' : 'practice') + '/' + reverse[2]);
      const material = note.materialId && studySource('/files/' + encodeURIComponent(note.materialId));
      const links = [...new Set([original, reading, set, material].filter(Boolean))]
        .map(source => 'Study source: ' + source);
      const quote = note.quote ? ['Transcript excerpt: ' + note.quote] : [];
      return ['## ' + heading, ...links, ...quote, note.body].join('\n\n');
    }).join('\n\n');
    await tx.store.add({ id, title, body, courseId: commonCourse(notes), topicId: null, materialId: null, createdAt: now, updatedAt: now });
    await tx.done;
    route = '/notes/' + id;
  }
  notifyChanged();
  return route;
}
