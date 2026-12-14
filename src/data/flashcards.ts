import { logStudy } from './studyLog';
import { clearStudyState, readStudyState, writeStudyState } from './studyState';
import type { PastedCard } from './pasteRules';
import { getDb, notifyChanged } from './db';
import { examsAhead, nextProgress } from './flashcardRules';
import { localNow } from './plannerRules';
import type { CardProgress, CardRating, Deck, Flashcard } from './types';
import { studySource } from './readingCards';
import { moveToTrash } from './trash';

export const MAX_CARD_SIDE = 5000;

export const listDecks = async (): Promise<Deck[]> => {
  const decks = await (await getDb()).getAll('decks');
  return decks.sort((a, b) => a.name.localeCompare(b.name));
};
export const getDeck = async (id: string) => (await getDb()).get('decks', id);
export const listCards = async (): Promise<Flashcard[]> => (await getDb()).getAll('cards');
export const listDeckCards = async (deckId: string): Promise<Flashcard[]> => {
  const cards = await (await getDb()).getAllFromIndex('cards', 'deckId', deckId);
  return cards.sort((a, b) => a.createdAt - b.createdAt);
};
export const listCardProgress = async (): Promise<Map<string, CardProgress>> =>
  new Map((await (await getDb()).getAll('cardProgress')).map((entry) => [entry.cardId, entry]));

export async function createDeck(name: string, courseId: string | null, topicId: string | null): Promise<Deck> {
  const now = Date.now();
  const deck: Deck = { id: crypto.randomUUID(), name: name.trim(), courseId, topicId, createdAt: now, updatedAt: now };
  await (await getDb()).put('decks', deck);
  notifyChanged();
  return deck;
}

export async function updateDeck(id: string, changes: Pick<Deck, 'name' | 'courseId' | 'topicId'>): Promise<void> {
  const tx = (await getDb()).transaction('decks', 'readwrite');
  const deck = await tx.store.get(id);
  if (!deck) throw new Error('This deck no longer exists.');
  await tx.store.put({ ...deck, ...changes, name: changes.name.trim(), updatedAt: Math.max(Date.now(), deck.updatedAt + 1) });
  await tx.done;
  notifyChanged();
}

/** Moves the deck, its cards and their review progress to Trash, where they can be restored together. */
export const deleteDeck = (id: string): Promise<void> => moveToTrash('deck', id);

export async function addCard(deckId: string, front: string, back: string): Promise<void> {
  const db = await getDb();
  const now = Date.now();
  await db.put('cards', { id: crypto.randomUUID(), deckId, front: front.trim(), back: back.trim(), createdAt: now, updatedAt: now });
  notifyChanged();
}

/** Fixing a card's wording keeps its place in the schedule. */
export async function updateCard(id: string, front: string, back: string): Promise<void> {
  const tx = (await getDb()).transaction('cards', 'readwrite');
  const card = await tx.store.get(id);
  if (!card) throw new Error('This card no longer exists.');
  await tx.store.put({ ...card, front: front.trim(), back: back.trim(), updatedAt: Math.max(Date.now(), card.updatedAt + 1) });
  await tx.done;
  notifyChanged();
}

export async function deleteCard(id: string): Promise<void> {
  const tx = (await getDb()).transaction(['cards', 'cardProgress'], 'readwrite');
  await tx.objectStore('cards').delete(id);
  await tx.objectStore('cardProgress').delete(id);
  await tx.done;
  notifyChanged();
}

/** Saves one answer. The reading and writing happen together, so nothing is lost or counted twice. */
export async function rateCard(cardId: string, rating: CardRating): Promise<void> {
  const tx = (await getDb()).transaction(['cards', 'cardProgress', 'decks', 'plannerItems'], 'readwrite');
  const card = await tx.objectStore('cards').get(cardId);
  if (!card) throw new Error('This card no longer exists.');
  const today = localNow().date;
  const courseId = (await tx.objectStore('decks').get(card.deckId))?.courseId;
  const examIn = courseId ? examsAhead(await tx.objectStore('plannerItems').getAll(), today).get(courseId) : null;
  const current = await tx.objectStore('cardProgress').get(cardId);
  await tx.objectStore('cardProgress').put(nextProgress(cardId, current, rating, today, Date.now(), examIn));
  await tx.done;
  await logStudy('cards');
  notifyChanged();
}

/*
 * A review in progress: which cards are left, in order, and the running tally. Kept so leaving
 * and coming back picks up the same review instead of starting it over.
 */
export interface ReviewSession {
  /** The review it belongs to (deck, course and mode), so another review never picks it up. */
  url: string;
  cardIds: string[];
  tally: Record<CardRating, number>;
  /** When it was last answered. A review left longer ago than a study sitting starts fresh. */
  savedAt?: number;
}
/** How long a review left part-way waits to be picked up; after that, today's due cards come first. */
export const REVIEW_RESUME_MS = 12 * 60 * 60 * 1000;
export const loadReviewSession = () => readStudyState<ReviewSession>('reviewSession');
export const saveReviewSession = (session: ReviewSession) => writeStudyState('reviewSession', session);
export const clearReviewSession = () => clearStudyState('reviewSession');


export async function saveImportedCards(name: string, courseId: string | null, entries: (PastedCard & { sourceUrl?: string })[], existingDeckId?: string, sourceUrl?: string): Promise<string> {
  const source = studySource(sourceUrl);
  if (sourceUrl !== undefined && (!source || existingDeckId)) throw new Error('Choose a valid source and a new deck for these cards.');
  if (entries.some((entry) => entry.sourceUrl !== undefined && !studySource(entry.sourceUrl))) throw new Error('Check the original sources for these cards.');
  if (entries.some((entry) => entry.front.length > MAX_CARD_SIDE || entry.back.length > MAX_CARD_SIDE)) {
    throw new Error(`Keep each side of a flashcard under ${MAX_CARD_SIDE} characters.`);
  }
  const tx = (await getDb()).transaction(['courses', 'decks', 'cards'], 'readwrite');
  const decks = tx.objectStore('decks');
  const now = Date.now();
  if ((courseId && !(await tx.objectStore('courses').getKey(courseId))) || (existingDeckId && !(await decks.getKey(existingDeckId)))) {
    await tx.done;
    throw new Error('Choose a course and deck that still exist.');
  }
  const deckId = existingDeckId ?? crypto.randomUUID();
  if (!existingDeckId) await decks.add({ id: deckId, name: name.trim(), courseId, topicId: null, ...(source ? { sourceUrl: source } : {}), createdAt: now, updatedAt: now });
  await Promise.all([...entries.map((entry) => {
    const original = studySource(entry.sourceUrl);
    return tx.objectStore('cards').add({
      id: crypto.randomUUID(), deckId, front: entry.front, back: entry.back,
      ...(original ? { sourceUrl: original } : {}), createdAt: now, updatedAt: now,
    });
  }), tx.done]);
  notifyChanged();
  return deckId;
}
