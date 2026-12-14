import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getDeck, listDeckCards } from '../data/flashcards';
import { makeMatchRound, matchableCards, MAX_MATCH_PAIRS, MIN_MATCH_PAIRS } from '../data/matchRules';
import type { Flashcard } from '../data/types';
import { useLive } from '../data/useLive';

type Side = 'front' | 'back';
interface Picked { id: string; side: Side }

function MatchRound({ cards }: { cards: Flashcard[] }) {
  const [round, setRound] = useState(() => makeMatchRound(cards));
  const [picked, setPicked] = useState<Picked>();
  const [matched, setMatched] = useState<Set<string>>(() => new Set());
  const [feedback, setFeedback] = useState('');
  const [tries, setTries] = useState(0);
  const [missed, setMissed] = useState<Set<string>>(() => new Set());
  const firstUnmatched = useRef<HTMLButtonElement>(null);
  const replay = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);
  const done = matched.size === round.terms.length && round.terms.length > 0;
  const nextTerm = round.terms.find((card) => !matched.has(card.id))?.id;
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    if (done) replay.current?.focus();
    else firstUnmatched.current?.focus();
  }, [matched, done, round]);

  function choose(id: string, side: Side) {
    if (matched.has(id)) return;
    if (!picked || picked.side === side) {
      const same = picked?.id === id && picked.side === side;
      setPicked(same ? undefined : { id, side });
      setFeedback(same ? 'Selection cleared.' : side === 'front' ? 'Now choose the matching answer.' : 'Now choose the matching prompt.');
      return;
    }
    setTries((count) => count + 1);
    if (id === picked.id) {
      const next = new Set(matched).add(id);
      moveFocus.current = true;
      setMatched(next);
      setFeedback(next.size === round.terms.length ? 'Round complete.' : 'That matches.');
    } else {
      setMissed(before => new Set(before).add(side === 'front' ? id : picked.id));
      setFeedback('Not a match. Try another pair.');
    }
    setPicked(undefined);
  }

  function playAgain(mode: 'full' | 'quick' | 'missed' = 'full') {
    moveFocus.current = true;
    // Include a familiar pair when needed; a one-pair board has no meaningful choices.
    const retry = missed.size === 1
      ? [...round.terms.filter(card => missed.has(card.id)), ...round.terms.filter(card => !missed.has(card.id)).slice(0, 1)]
      : round.terms.filter(card => missed.has(card.id));
    setRound(makeMatchRound(mode === 'missed' ? retry : cards, Math.random, mode === 'quick' ? 3 : MAX_MATCH_PAIRS));
    setPicked(undefined);
    setMatched(new Set());
    setTries(0);
    setMissed(new Set());
    setFeedback('New round ready.');
  }

  return (
    <section aria-label="Matching round" data-testid="matching-round">
      <p className="muted">Pick one prompt and one answer in either order. There’s no timer. This does not change your grades or flashcard review schedule.</p>
      <p role="status"><strong>{matched.size} of {round.terms.length} pairs matched.</strong> {feedback}</p>
      {!done ? (
        <div className="match-columns">
          {(['front', 'back'] as const).map((side) => (
            <section key={side} aria-label={side === 'front' ? 'Prompts' : 'Answers'}>
              <h2>{side === 'front' ? 'Prompts' : 'Answers'}</h2>
              <ul>
                {(side === 'front' ? round.terms : round.answers).map((card) => (
                  <li key={card.id}>
                    <button
                      className="button match-card"
                      type="button"
                      ref={side === 'front' && card.id === nextTerm ? firstUnmatched : undefined}
                      disabled={matched.has(card.id)}
                      aria-pressed={picked?.id === card.id && picked.side === side}
                      onClick={() => choose(card.id, side)}
                    >{card[side]}{matched.has(card.id) && <span className="muted small">Matched</span>}</button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <div className="notice" data-testid="match-complete">
          <p>You found all {round.terms.length} matches in {tries} {tries === 1 ? 'try' : 'tries'}.</p>
          <div className="session-actions">
            <button ref={replay} className="button primary" type="button" onClick={() => playAgain()}>Play another round</button>
            {missed.size > 0 && <button className="button" type="button" onClick={() => playAgain('missed')}>Retry missed pairs</button>}
            {matchableCards(cards).length > 3 && <button className="button" type="button" onClick={() => playAgain('quick')}>Play 3 pairs</button>}
          </div>
        </div>
      )}
    </section>
  );
}

export function MatchCardsPage() {
  const { id = '' } = useParams();
  const { data, error } = useLive(async () => {
    const [deck, cards] = await Promise.all([getDeck(id), listDeckCards(id)]);
    return { deck, cards };
  }, [id]);
  return (
    <div className="page">
      <p><Link className="button quiet back-link" to={data?.deck ? `/cards/${id}` : '/cards'}>{data?.deck ? 'Back to deck' : 'Back to Flashcards'}</Link></p>
      <h1>Match cards</h1>
      <div className="session-actions"><Link className="button" to="/review/matching">Choose another deck</Link></div>
      {error ? <p className="error" role="alert">These cards couldn’t be loaded. {error.message}</p>
        : !data ? <p className="muted">Loading…</p>
        : !data.deck ? <p className="muted">This deck doesn’t exist.</p>
        : <><p>{data.deck.name}</p>
          {matchableCards(data.cards).length >= MIN_MATCH_PAIRS
            ? <MatchRound cards={data.cards} key={`${id}:${data.cards.map((card) => `${card.id}:${card.updatedAt}`).join(',')}`} />
            : <p className="notice">Add at least two cards with different prompts and answers to play.</p>}
        </>}
    </div>
  );
}
