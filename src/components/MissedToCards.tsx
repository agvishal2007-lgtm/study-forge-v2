import { useState } from 'react';
import { Link } from 'react-router-dom';
import { listCards, listDecks, MAX_CARD_SIDE, saveImportedCards } from '../data/flashcards';
import { useLive } from '../data/useLive';

export interface Missed { prompt: string; answer: string; explanation: string }

/** Turns missed questions into flashcards, so they come back on later days and can be talked through. */
export function MissedToCards({ missed, courseId, name }: { missed: Missed[]; courseId: string | null; name: string }) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const cards = missed.filter((entry) => entry.prompt.trim() && entry.answer.trim()).map((entry) => ({
    front: entry.prompt.trim().slice(0, MAX_CARD_SIDE),
    back: [entry.answer.trim(), entry.explanation.trim()].filter(Boolean).join('\n\n').slice(0, MAX_CARD_SIDE),
  }));
  // Only what no "Missed" deck holds yet is offered, so nothing is made twice.
  const { data } = useLive(async () => {
    const [decks, saved] = await Promise.all([listDecks(), listCards()]);
    const made = new Set(decks.filter((deck) => deck.name.startsWith('Missed: ')).map((deck) => deck.id));
    const held = saved.filter((card) => made.has(card.deckId));
    return {
      fresh: cards.filter((card) => !held.some((other) => other.front === card.front)),
      deckId: held.find((other) => cards.some((card) => card.front === other.front))?.deckId ?? null,
    };
  }, [JSON.stringify(cards)]);
  if (!cards.length || !data) return null;
  const fresh = data.fresh;
  if (!fresh.length) return <p className="session-actions" data-testid="missed-cards">
    <span>These are in your flashcards.</span> <Link className="button" to={`/cards/review?deck=${encodeURIComponent(data.deckId ?? '')}`}>Review them</Link>
  </p>;
  return <div data-testid="missed-cards">
    <p className="session-actions"><button type="button" className="button" disabled={busy} onClick={() => {
      setBusy(true);
      setFailure('');
      saveImportedCards('Missed: ' + name, courseId, fresh)
        .catch((error: Error) => setFailure(`That wasn't saved. ${error.message}`))
        .finally(() => setBusy(false));
    }}>Make {fresh.length === 1 ? 'a flashcard' : `${fresh.length} flashcards`} from what you missed</button></p>
    {failure && <p className="error" role="alert">{failure}</p>}
  </div>;
}
