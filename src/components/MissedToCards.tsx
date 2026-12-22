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
  // A deck that already holds every one of these is offered again, rather than making a twin.
  const { data } = useLive(async () => {
    const [decks, saved] = await Promise.all([listDecks(), listCards()]);
    const deck = decks.find((entry) => entry.name.startsWith('Missed: ')
      && cards.every((card) => saved.some((other) => other.deckId === entry.id && other.front === card.front)));
    return { deckId: deck?.id ?? null };
  }, [JSON.stringify(cards)]);
  if (!cards.length || !data) return null;
  if (data.deckId) return <p className="session-actions" data-testid="missed-cards">
    <span>These are in your flashcards.</span> <Link className="button" to={`/cards/review?deck=${encodeURIComponent(data.deckId)}`}>Review them</Link>
  </p>;
  return <div data-testid="missed-cards">
    <p className="session-actions"><button type="button" className="button" disabled={busy} onClick={() => {
      setBusy(true);
      setFailure('');
      saveImportedCards('Missed: ' + name, courseId, cards)
        .catch((error: Error) => setFailure(`That wasn't saved. ${error.message}`))
        .finally(() => setBusy(false));
    }}>Make {cards.length === 1 ? 'a flashcard' : `${cards.length} flashcards`} from what you missed</button></p>
    {failure && <p className="error" role="alert">{failure}</p>}
  </div>;
}
