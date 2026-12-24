import { ReadAloud } from '../components/ReadAloud';
import { gradeQuizAnswer, quizCommand } from '../data/podcastQuiz';
import { canListen, hush, listen, micNotice, say } from '../data/podcastVoice';
import { studySource, savedStudySource, savedStudySourceLabel } from '../data/readingCards';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { clearReviewSession, listCardProgress, listCards, listDecks, loadReviewSession, rateCard, REVIEW_RESUME_MS, saveReviewSession } from '../data/flashcards';
import { daysBeforeExam, describeInterval, dueQueue, examsAhead, isWeak, outcome } from '../data/flashcardRules';
import { getDisplayPrefs, useDisplayPrefs } from '../data/displayPrefs';
import { inChosenOrder, sidesFor } from '../data/studyToolRules';
import { localNow } from '../data/plannerRules';
import { matchesCourseScope, scopedPath } from '../data/courseScope';
import { listPlannerItems } from '../data/planner';
import { useStudyClock } from '../data/studyClock';
import { CARD_RATINGS, type CardProgress, type CardRating, type Flashcard } from '../data/types';

type Mode = 'due' | 'practice' | 'weak';

/*
 * The days until a card comes back. On a new card Hard and Good both say 1 day, which looked like
 * no difference; the real difference is the step after, so that's shown when the days match.
 */
function ratingHint(current: Parameters<typeof outcome>[0], rating: CardRating, examIn?: number): string {
  const now = outcome(current, rating);
  // Before an exam the wait is cut short, so what the button says is what really happens.
  const capped = daysBeforeExam(now.days, examIn);
  if (capped !== now.days) return describeInterval(capped);
  const other = rating === 'Hard' ? outcome(current, 'Good') : rating === 'Good' ? outcome(current, 'Hard') : null;
  if (!other || other.days !== now.days) return describeInterval(now.days);
  const after = outcome({ stage: now.stage }, 'Good').days;
  return `${describeInterval(now.days)}, then ${describeInterval(after)}`;
}

/** Where a dragged card would land: left, right, or pulled down to the middle. Anything short stays put. */
function dropTarget(x: number, y: number): CardRating | null {
  if (Math.abs(x) >= 70 && Math.abs(x) > Math.abs(y)) return x > 0 ? 'Good' : 'Again';
  return y >= 70 && y >= Math.abs(x) ? 'Hard' : null;
}
const DROPS = [['Again', '← Again'], ['Hard', '↓ Unsure'], ['Good', 'Good →']] as const;

export function ReviewPage() {
  const { search } = useLocation();
  return <ReviewSession key={search} />;
}

function ReviewSession() {
  const [params] = useSearchParams();
  const { pathname, search } = useLocation();
  const url = `${pathname}${search}`;
  const [removed, setRemoved] = useState(0);
  const deckId = params.get('deck');
  const courseId = params.get('course') ?? '';
  const mode: Mode = params.get('mode') === 'practice' ? 'practice' : params.get('mode') === 'weak' ? 'weak' : 'due';
  const saves = mode === 'due';
  useStudyClock(courseId === 'none' ? null : courseId || null);
  const [queue, setQueue] = useState<Flashcard[] | null>(null);
  const [progress, setProgress] = useState<Map<string, CardProgress>>(new Map());
  const [deckNames, setDeckNames] = useState<Map<string, string>>(new Map());
  /** Each deck's days until its course's next exam, for the decks that have one. */
  const [examIn, setExamIn] = useState<Map<string, number>>(new Map());
  const [loadFailure, setLoadFailure] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [failure, setFailure] = useState('');
  const [tally, setTally] = useState<Record<CardRating, number>>({ Again: 0, Hard: 0, Good: 0, Easy: 0 });
  const busy = useRef(false);
  // The live queue and tally, so a second key press arriving before the screen updates sees the
  // card that's really on screen, not the one it was pressed for.
  const queueNow = useRef<Flashcard[] | null>(null);
  const tallyNow = useRef<Record<CardRating, number>>({ Again: 0, Hard: 0, Good: 0, Easy: 0 });
  queueNow.current = queue;
  tallyNow.current = tally;
  const reveal = useRef<HTMLButtonElement>(null);
  const ratings = useRef<HTMLDivElement>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [flying, setFlying] = useState(false);
  const [talking, setTalking] = useState(false);
  const [heard, setHeard] = useState('');
  const [micProblem, setMicProblem] = useState('');

  // The list is set once at the start, so a card can't jump away mid-session.
  useEffect(() => {
    let active = true;
    Promise.all([listCards(), listCardProgress(), listDecks(), loadReviewSession(), listPlannerItems()]).then(([cards, saved, decks, resumed, planner]) => {
      if (!active) return;
      const ahead = examsAhead(planner, localNow().date);
      setExamIn(new Map(decks.flatMap(deck => deck.courseId && ahead.has(deck.courseId) ? [[deck.id, ahead.get(deck.courseId)!] as const] : [])));
      const courseDecks = courseId ? new Set(decks.filter(deck => matchesCourseScope(deck.courseId, courseId)).map(deck => deck.id)) : null;
      const inDeck = cards.filter(card => (!deckId || card.deckId === deckId) && (!courseDecks || courseDecks.has(card.deckId)));
      // The same review left part-way picks up where it stopped. A card deleted since is skipped, and said so.
      if (resumed && resumed.url === url && resumed.cardIds.length > 0 && Date.now() - (resumed.savedAt ?? 0) < REVIEW_RESUME_MS) {
        const byId = new Map(inDeck.map((entry) => [entry.id, entry]));
        const left = resumed.cardIds.flatMap((id) => (byId.has(id) ? [byId.get(id) as Flashcard] : []));
        if (left.length > 0) {
          setProgress(saved);
          setDeckNames(new Map(decks.map((deck) => [deck.id, deck.name])));
          setTally(resumed.tally);
          setRemoved(resumed.cardIds.length - left.length);
          setQueue(left);
          return;
        }
      }
      setProgress(saved);
      setDeckNames(new Map(decks.map((deck) => [deck.id, deck.name])));
      /*
       * The student's chosen order is applied once, here, as the queue is built — not on each
       * render, which would reorder the deck between one card and the next. Each card's own
       * schedule is kept per card, so the order it is seen in changes nothing about when it
       * returns.
       */
      const order = getDisplayPrefs().cardOrder;
      const seed = `${deckId ?? 'all'}-${mode}-${localNow().date}`;
      if (mode === 'due') setQueue(inChosenOrder(dueQueue(inDeck, saved, localNow().date), order, seed));
      else if (mode === 'weak') setQueue(inChosenOrder(inDeck.filter((card) => isWeak(saved.get(card.id))), order, seed));
      else setQueue(inChosenOrder([...inDeck].sort((a, b) => a.createdAt - b.createdAt), order, seed));
    }).catch((error: Error) => { if (active) setLoadFailure(error.message); });
    return () => { active = false; };
  }, [deckId, mode, courseId, url]);

  const card = queue?.[0];
  const prefs = useDisplayPrefs();
  const sides = sidesFor(card ?? { front: '', back: '' }, prefs.cardSide);

  const rate = useCallback(async (rating: CardRating) => {
    // A fast double press, or a press for a card already rated, counts once.
    if (!card || busy.current || queueNow.current?.[0]?.id !== card.id) return;
    busy.current = true;
    setFailure('');
    try {
      if (saves) await rateCard(card.id, rating);
      setProgress((current) => (saves ? new Map(current).set(card.id, {
        ...(current.get(card.id) as CardProgress),
        cardId: card.id,
        stage: outcome(current.get(card.id), rating).stage,
      }) : current));
      const nextTally = { ...tallyNow.current, [rating]: tallyNow.current[rating] + 1 };
      const rest = (queueNow.current ?? []).slice(1);
      const nextQueue = rating === 'Again' ? [...rest, card] : rest;
      queueNow.current = nextQueue;
      tallyNow.current = nextTally;
      // Kept on the device before the next card shows, so closing the tab right after loses nothing.
      if (nextQueue.length > 0) await saveReviewSession({ url, cardIds: nextQueue.map((entry) => entry.id), tally: nextTally, savedAt: Date.now() }).catch(() => undefined);
      else await clearReviewSession().catch(() => undefined);
      setTally(nextTally);
      setQueue(nextQueue);
      setRevealed(false);
    } catch (error) {
      setFailure(`That answer wasn't saved. Try again. ${(error as Error).message}`);
    } finally {
      busy.current = false;
    }
  }, [card, saves, url]);

  // A dropped card slides off its side before the next one shows.
  const fling = (rating: CardRating) => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setDrag(null); void rate(rating); return; }
    setFlying(true);
    setDrag(rating === 'Hard' ? { x: 0, y: window.innerHeight } : { x: (rating === 'Good' ? 1 : -1) * window.innerWidth, y: 0 });
    setTimeout(() => { void rate(rating).finally(() => { setDrag(null); setFlying(false); }); }, 220);
  };

  useEffect(() => {
    if (!revealed) reveal.current?.focus({ preventScroll: true });
    // On a phone the rating buttons can land below the screen's edge, so bring all four into view.
    else ratings.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [revealed, card]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]')) return;
      if (event.target instanceof Element && event.target.closest('input, select, textarea')) return;
      const sideways = event.key === 'ArrowRight' ? 'Good' : event.key === 'ArrowLeft' ? 'Again' : null;
      if (!revealed) {
        if (sideways && !event.repeat) { event.preventDefault(); setRevealed(true); }
        return;
      }
      const rating = sideways && !event.repeat ? sideways : CARD_RATINGS[Number(event.key) - 1];
      if (rating) {
        event.preventDefault();
        void rate(rating);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [revealed, rate]);

  // The same back-and-forth as the podcast quiz: hear the card, answer, hear it back, rate it.
  useEffect(() => {
    setHeard('');
    if (!talking || !card) return;
    let stop = () => {};
    const hear = (then: (said: string) => void) => {
      stop = listen(then, message => { setTalking(false); setMicProblem(message); });
    };
    const question = { id: card.id, prompt: sides.shown, answer: sides.hidden, passage: '', blank: false };
    const takeRating = () => hear(said => {
      const word = said.trim().toLowerCase().replace(/[.!]$/, '');
      const rating = CARD_RATINGS.find(one => one.toLowerCase() === word);
      if (rating) void rate(rating);
      else if (word === 'repeat') say(`The answer is: ${sides.hidden}`, takeRating);
      else if (word === 'stop') setTalking(false);
      else takeRating();
    });
    const takeAnswer = () => hear(said => {
      const command = quizCommand(said);
      if (command === 'stop') { setTalking(false); return; }
      if (command === 'repeat') { say(sides.shown, takeAnswer); return; }
      let verdict = '';
      if (command !== 'skip') {
        setHeard(said);
        const { result } = gradeQuizAnswer(question, said);
        verdict = result === 'got' ? 'You got the key words. ' : result === 'partly' ? 'Partly there. ' : 'Not yet. ';
      }
      setRevealed(true);
      say(`${verdict}The answer is: ${sides.hidden}. Say again, hard, good, or easy.`, takeRating);
    });
    say(sides.shown, takeAnswer);
    return () => { stop(); hush(); };
    // A new queue means a new card, even when the same one comes straight back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, talking]);

  if (loadFailure) return <div className="page"><h1>Flashcards</h1><p className="error" role="alert">Your cards couldn't be loaded. {loadFailure}</p></div>;
  if (!queue) return <p className="page muted">Loading…</p>;
  const reviewed = CARD_RATINGS.reduce((sum, rating) => sum + tally[rating], 0);
  const back = deckId ? `/cards/${deckId}` : scopedPath('/cards', courseId);

  if (!card) {
    return (
      <div className="page review-page review-done">
        <h1>{reviewed > 0 ? 'All done' : 'Nothing to review'}</h1>
        {reviewed > 0
          ? (
            <>
              <p data-testid="review-summary">You answered {reviewed} {reviewed === 1 ? 'time' : 'times'}: {CARD_RATINGS.map((rating) => `${tally[rating]} ${rating}`).join(', ')}.</p>
              {saves ? <p className="muted">Your progress is saved, and each card will come back when it's due.</p> : <p className="muted">Practice doesn't change your schedule.</p>}
            </>
          )
          : <p className="muted">Nothing is due right now. Come back later, or practice any time from a deck.</p>}
        {/* A next step, not only the way back: home to Today, or a game with the same cards. */}
        <p className="session-actions">
          <Link className="button primary" to={back}>{deckId ? 'Back to deck' : 'Back to Flashcards'}</Link>
          {saves && tally.Again + tally.Hard > 0 && <Link className="button" to={deckId ? `/cards/review?mode=weak&deck=${encodeURIComponent(deckId)}` : scopedPath('/cards/review?mode=weak', courseId)}>Practice the hard ones</Link>}
          <Link className="button" to="/">Back to Today</Link>
          {deckId && reviewed > 0 && <Link className="button" to="/review/matching">Play Matching</Link>}
        </p>
      </div>
    );
  }

  const original = studySource(card.sourceUrl);
  // Cards from several decks can be waiting together, so the count only names a deck when it's the only one.
  const oneDeck = queue.every((entry) => entry.deckId === card.deckId);
  const deckName = deckNames.get(card.deckId) ?? 'this deck';
  return (
    <div className="page review-page">
      <header className="course-head">
        <div>
          <h1>{saves ? 'Review' : mode === 'weak' ? 'Practice weak cards' : 'Practice'}</h1>
          <p className="muted" data-testid="review-left">{queue.length} left{oneDeck ? ` in ${deckName}` : `. This card is from ${deckName}`}{saves ? '' : ". This doesn't change your schedule."}</p>
        </div>
        <Link className="button" to={back}>Stop for now</Link>
      </header>
      {saves && examIn.has(card.deckId) && <p className="muted small" data-testid="review-exam">There’s an exam {examIn.get(card.deckId) === 1 ? 'tomorrow' : `in ${examIn.get(card.deckId)} days`}, so these cards come back before it.</p>}
      {removed > 0 && <p className="notice">Picked up where you left off. {removed} {removed === 1 ? 'card was' : 'cards were'} deleted since, so {removed === 1 ? 'it is' : 'they are'} skipped.</p>}
      {/*
        * Which side comes first is the student's choice. The test ids stay with the side of the
        * card they name — card-front is always the card's front — so what is hidden and what is
        * shown changes, and nothing about the card itself does.
        */}
      {/* Clicking the card turns it over too. The button does the same, for a keyboard or a screen reader. */}
      <article key={`${card.id}:${reviewed}`} className="flashcard" data-testid="flashcard" aria-live="polite" data-turns={revealed ? undefined : 'true'}
        onClick={() => { if (!revealed && !window.getSelection()?.toString()) setRevealed(true); }}
        data-drags={revealed ? 'true' : undefined}
        data-held={drag && !flying ? 'true' : undefined}
        style={drag ? { transform: `translate(${drag.x}px, ${drag.y}px) rotate(${drag.x / 30}deg)` } : undefined}
        onPointerDown={(event) => {
          if (flying || event.button !== 0 || (!revealed && event.pointerType === 'mouse')) return;
          swipe.current = { x: event.clientX, y: event.clientY };
          // Keeps following the card even when the pointer leaves it.
          if (revealed) event.currentTarget.setPointerCapture?.(event.pointerId);
        }}
        onPointerMove={(event) => {
          const from = swipe.current;
          if (from && revealed) setDrag({ x: event.clientX - from.x, y: event.clientY - from.y });
        }}
        onPointerCancel={() => { swipe.current = null; setDrag(null); }}
        onPointerUp={(event) => {
          const from = swipe.current;
          swipe.current = null;
          if (!from) { if (!flying) setDrag(null); return; }
          const target = dropTarget(event.clientX - from.x, event.clientY - from.y);
          // Before the answer shows, a sideways swipe only turns the card over.
          if (revealed && target) { fling(target); return; }
          setDrag(null);
          if (!revealed && target && target !== 'Hard') setRevealed(true);
        }}>
        {drag && dropTarget(drag.x, drag.y) && <span className="drop-stamp" aria-hidden="true">{DROPS.find(([rating]) => rating === dropTarget(drag.x, drag.y))?.[1]}</span>}
        <p className="flashcard-label">{sides.flipped ? 'Back' : 'Front'}</p>
        <p className="card-text flashcard-text" data-testid={sides.flipped ? 'card-back' : 'card-front'}>{sides.shown}</p>
        {revealed && (
          <>
            <hr />
            <p className="flashcard-label">{sides.flipped ? 'Front' : 'Back'}</p>
            <p className="card-text flashcard-text" data-testid={sides.flipped ? 'card-front' : 'card-back'}>{sides.hidden}</p>
          </>
        )}
      </article>
      {revealed && (
        <div className="drop-row" aria-hidden="true">
          {DROPS.map(([rating, label]) => <span key={rating} data-on={drag && dropTarget(drag.x, drag.y) === rating ? 'true' : undefined}>{label}</span>)}
        </div>
      )}
      {revealed && original && <p>{savedStudySource(original) ? <Link to={original} target="_blank" rel="noopener noreferrer">{savedStudySourceLabel(original)}</Link> : <a href={original} target="_blank" rel="noopener noreferrer">Open reading source</a>}</p>}
      {/* The answer is only read when asked for, and reading it turns the card over. */}
      <div className="session-actions">
        <ReadAloud text={sides.shown} />
        <ReadAloud text={sides.hidden} startLabel="Read the back" onStart={() => setRevealed(true)} />
      </div>
      {canListen() && <>
        <div className="session-actions">
          <button className="button" type="button" onClick={() => { setMicProblem(''); setRevealed(false); setTalking(!talking); }}>{talking ? 'Stop talking' : 'Talk through my cards'}</button>
        </div>
        <p className="muted small" role="status">{!talking ? micNotice : revealed ? 'Say “again”, “hard”, “good”, or “easy”.' : 'Say your answer, or “skip” or “repeat”.'}</p>
      </>}
      {talking && heard && <p data-testid="review-heard"><strong>You said:</strong> {heard}</p>}
      {micProblem && <p className="error" role="alert">{micProblem}</p>}
      {failure && <p className="error" role="alert">{failure}</p>}
      {!revealed
        ? <div className="session-actions"><button ref={reveal} className="button primary" onClick={() => setRevealed(true)}>Reveal answer</button></div>
        : (
          <>
            <p className="muted">How well did you remember it?</p>
            <p className="muted small review-moves">Or drag the card: left for Again, down to the middle for Unsure (saved as Hard), right for Good. Arrow keys do Again and Good.</p>
            <div ref={ratings} className="rating-row" role="group" aria-label="How well did you remember it?">
              {CARD_RATINGS.map((rating, index) => (
                <button key={rating} className={rating === 'Good' ? 'button primary' : 'button'} onClick={() => void rate(rating)}>
                  <span>{rating}</span>
                  {saves && <small>{ratingHint(progress.get(card.id), rating, examIn.get(card.deckId))}</small>}
                  <span className="sr-only"> (press {index + 1})</span>
                </button>
              ))}
            </div>
          </>
        )}
    </div>
  );
}
