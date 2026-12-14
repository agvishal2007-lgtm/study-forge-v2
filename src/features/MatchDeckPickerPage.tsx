import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { matchesCourseScope, scopedPath } from '../data/courseScope';
import { listDeckCards, listDecks } from '../data/flashcards';
import { matchableCards, MIN_MATCH_PAIRS } from '../data/matchRules';
import { useLive } from '../data/useLive';
import './ReviewGamesPage.css';

export default function MatchDeckPickerPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const course = params.get('course') ?? '';
  const [deckId, setDeckId] = useState('');
  const { data: decks, error: decksError } = useLive(listDecks);
  const pairs = useLive(async () => ({
    deckId,
    count: deckId ? matchableCards(await listDeckCards(deckId)).length : 0,
  }), [deckId]);
  const available = decks?.filter(entry => matchesCourseScope(entry.courseId, course));
  const deck = available?.find(entry => entry.id === deckId);
  const count = pairs.data?.deckId === deckId && !pairs.loading ? pairs.data.count : undefined;
  const playable = Boolean(deck && count !== undefined && count >= MIN_MATCH_PAIRS);

  return <div className="page review-game">
    <p><Link className="button quiet back-link" to="/review">Back to Review</Link></p>
    <header className="workspace-page-head"><div>
      <span className="workspace-eyebrow">Review</span>
      <h1>Matching game</h1>
      <p className="muted">Pick a flashcard deck and match prompts to their answers. Your deck and review schedule stay unchanged.</p>
    </div></header>
    <section className="review-game-panel" aria-label="Choose a deck for Matching">
      {decksError ? <p className="error" role="alert">Your flashcard decks couldn’t be loaded. Try again from Flashcards.</p>
        : !decks ? <p role="status">Loading your flashcard decks…</p>
        : available?.length === 0 ? <p>{course ? 'No flashcard decks match this filter.' : 'No flashcard decks yet.'} Add a deck with at least {MIN_MATCH_PAIRS} different prompts and answers to play.</p>
        : <form onSubmit={event => {
          event.preventDefault();
          if (playable) navigate('/cards/' + encodeURIComponent(deckId) + '/match');
        }}>
          <label>Flashcard deck<select value={deck ? deckId : ''} onChange={event => setDeckId(event.target.value)} aria-describedby="match-deck-readiness">
            <option value="">Choose a deck</option>
            {available?.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select></label>
          <p id="match-deck-readiness" className="muted" role="status">{!deck ? 'Choose an existing deck.'
            : pairs.error ? 'Couldn’t load this deck’s cards. Try another deck or open Flashcards.'
            : count === undefined ? 'Checking this deck…'
            : playable ? `${count} distinct pairs are available.`
            : `This deck needs at least ${MIN_MATCH_PAIRS} different prompts and answers to play.`}</p>
          <div className="session-actions">
            <button className="button primary" type="submit" disabled={!playable}>Start matching</button>
            {deck && count !== undefined && !playable && <Link className="button" to={'/cards/' + encodeURIComponent(deckId)}>Open this deck</Link>}
          </div>
        </form>}
      <div className="session-actions match-deck-other"><Link className="button" to={scopedPath("/cards", course)}>Open Flashcards</Link>{course && <Link className="button" to="/review/matching">Show all decks</Link>}</div>
    </section>
  </div>;
}
