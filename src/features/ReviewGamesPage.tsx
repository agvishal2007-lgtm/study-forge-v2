import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { matchesCourseScope, scopedPath } from '../data/courseScope';
import { listDeckCards, listDecks } from '../data/flashcards';
import { readSortItems, shuffleReviewItems, type SortItem } from '../data/reviewGames';
import { useLive } from '../data/useLive';
import './ReviewGamesPage.css';

type RecallCard = { id: string; front: string; back: string };
type RecallAnswer = { card: RecallCard; remembered: boolean };

function RecallRound({ cards, onExit }: { cards: RecallCard[]; onExit: () => void }) {
  const [round, setRound] = useState(cards);
  const [answers, setAnswers] = useState<RecallAnswer[]>([]);
  const [typed, setTyped] = useState('');
  const [revealed, setRevealed] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const check = useRef<HTMLDivElement>(null);
  const finish = useRef<HTMLHeadingElement>(null);
  const current = round[answers.length];
  useEffect(() => {
    if (!current) finish.current?.focus();
    else if (revealed) check.current?.focus();
    else input.current?.focus();
  }, [current, revealed]);
  const missed = answers.filter(answer => !answer.remembered);
  function grade(remembered: boolean) {
    if (!current || !revealed) return;
    setAnswers([...answers, { card: current, remembered }]);
    setTyped('');
    setRevealed(false);
  }
  function retry(onlyMissed: boolean) {
    setRound(onlyMissed ? missed.map(answer => answer.card) : cards);
    setAnswers([]);
    setTyped('');
    setRevealed(false);
  }
  return <section aria-label="Typed recall round" className="review-game-panel">
    {current ? <>
      <p role="status">Prompt {answers.length + 1} of {round.length}</p>
      <h2 className="review-game-prompt">{current.front}</h2>
      <form onSubmit={event => { event.preventDefault(); if (typed.trim()) setRevealed(true); }}>
        <label>Your answer<textarea ref={input} rows={3} maxLength={4000} value={typed} readOnly={revealed}
          placeholder="Try to remember before revealing" onChange={event => setTyped(event.target.value)} /></label>
        {!revealed && <div className="session-actions">
          <button type="submit" className="button primary" disabled={!typed.trim()}>Reveal answer</button>
          <button className="button" type="button" onClick={() => setRevealed(true)}>I don’t know yet</button>
        </div>}
      </form>
      {revealed && <div ref={check} tabIndex={-1} className="review-game-check">
        <h3>Saved answer</h3><p className="review-game-prompt">{current.back}</p>
        <p>Did your answer mean the same thing? You decide; wording can differ.</p>
        <div className="session-actions">
          <button className="button primary" type="button" onClick={() => grade(true)}>I remembered it</button>
          <button className="button" type="button" onClick={() => grade(false)}>Practice it again</button>
        </div>
      </div>}
    </> : <>
      <h2 ref={finish} tabIndex={-1}>Round complete</h2>
      <p>You remembered {answers.length - missed.length} of {round.length}.</p>
      <div className="session-actions">
        {missed.length > 0 && <button className="button primary" type="button" onClick={() => retry(true)}>Retry missed prompts</button>}
        <button className="button" type="button" onClick={() => retry(false)}>Replay all prompts</button>
      </div>
    </>}
    <button className="button" type="button" onClick={onExit}>Choose another deck</button>
  </section>;
}

function RecallGame({ initialDeck, course }: { initialDeck: string; course: string }) {
  const decks = useLive(listDecks);
  const available = decks.data?.filter(deck => matchesCourseScope(deck.courseId, course));
  const [deckId, setDeckId] = useState(initialDeck);
  const [cards, setCards] = useState<RecallCard[]>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  async function start() {
    if (!available?.some(deck => deck.id === deckId) || working) return;
    setWorking(true);
    setError('');
    try {
      const found = (await listDeckCards(deckId)).filter(card => card.front.trim() && card.back.trim());
      if (found.length) setCards(found);
      else setError('This deck has no complete cards.');
    } catch { setError('Couldn’t open that deck. Try again.'); }
    finally { setWorking(false); }
  }
  return <>
    <p className="page-lead">Type what you remember, reveal the saved answer, then check it yourself. This won’t change your flashcard schedule or grades.</p>
    {cards ? <RecallRound cards={cards} onExit={() => setCards(undefined)} /> : <section aria-label="Choose a recall deck" className="review-game-panel">
      {decks.error && <p role="alert">Decks couldn’t be loaded.</p>}
      {available?.length === 0 && <p>{course ? 'No decks match this filter.' : 'No decks yet. Make one from your notes or readings first.'}</p>}
      <form onSubmit={event => { event.preventDefault(); void start(); }}>
        <label>Flashcard deck<select value={available?.some(deck => deck.id === deckId) ? deckId : ''} onChange={event => setDeckId(event.target.value)} disabled={working}>
          <option value="">Choose a deck</option>
          {available?.map(deck => <option key={deck.id} value={deck.id}>{deck.name}</option>)}
        </select></label>
        <div className="session-actions"><button type="submit" className="button primary"
          disabled={working || !available?.some(deck => deck.id === deckId)}>Start typed recall</button>
          <Link className="button" to={scopedPath("/study/create?output=recall", course === "none" ? "" : course)}>Make a deck from study materials</Link>
          {course && <Link className="button" to="/review/games?mode=recall">Show all decks</Link>}</div>
      </form>
      {error && <p role="alert">{error}</p>}
    </section>}
  </>;
}

function SortRound({ items, onExit }: { items: SortItem[]; onExit: () => void }) {
  const [round, setRound] = useState(() => shuffleReviewItems(items));
  const [category, setCategory] = useState('');
  const [picked, setPicked] = useState('');
  const [done, setDone] = useState(0);
  const [missed, setMissed] = useState<SortItem[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const current = round[done];
  const categories = [...new Set(items.map(item => item.category))].sort((a,b) => a.localeCompare(b));
  useEffect(() => {
    if (picked) feedback.current?.focus();
    else heading.current?.focus();
  }, [done, picked, round]);
  return <section aria-label="Category sort round" className="review-game-panel">
    {current ? <>
      <p>Item {done + 1} of {round.length}</p>
      <h2 ref={heading} tabIndex={-1} className="review-game-prompt">{current.item}</h2>
      {!picked ? <form onSubmit={event => {
        event.preventDefault();
        if (!category) return;
        setPicked(category);
        if (category !== current.category) setMissed([...missed, current]);
      }}>
        <label>Which category?<select value={category} onChange={event => setCategory(event.target.value)}>
          <option value="">Choose a category</option>
          {categories.map(label => <option key={label} value={label}>{label}</option>)}
        </select></label>
        <div className="session-actions"><button type="submit" className="button primary" disabled={!category}>Check category</button></div>
      </form> : <div className="review-game-check" tabIndex={-1} ref={feedback}>
        <p>{picked === current.category ? 'Correct.' : 'Not quite.'} This belongs in <strong>{current.category}</strong>.</p>
        <button type="button" className="button primary" onClick={() => { setCategory(''); setPicked(''); setDone(done + 1); }}>Continue</button>
      </div>}
    </> : <>
      <h2 ref={heading} tabIndex={-1}>Round complete</h2>
      <p>You sorted {round.length - missed.length} of {round.length} correctly.</p>
      {missed.length > 0 && <button className="button primary" type="button" onClick={() => {
        setRound(shuffleReviewItems(missed)); setDone(0); setMissed([]);
      }}>Retry missed items</button>}
    </>}
    <button className="button review-game-exit" type="button" onClick={onExit}>Edit categories</button>
  </section>;
}

function SortGame() {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [items, setItems] = useState<SortItem[]>();
  return <>
    <p>Use your class materials to create your own categories. Study Forge only uses the categories you provide; it doesn’t guess.</p>
    {items ? <SortRound items={items} onExit={() => setItems(undefined)} /> : <section className="review-game-panel" aria-label="Set up category sort">
      <form onSubmit={event => {
        event.preventDefault();
        const parsed = readSortItems(text);
        if (parsed.error) { setError(parsed.error); return; }
        setError(''); setItems(parsed.items);
      }}>
        <label>Categories and items<textarea maxLength={15000} rows={7} value={text} onChange={event => { setText(event.target.value); setError(''); }}
          aria-describedby="category-format" placeholder={'Planet | Mars\nStar | The Sun\nPlanet | Venus'} /></label>
        <p id="category-format">Enter one <code>Category | Item</code> pair per line. This round isn’t saved to your library.</p>
        {error && <p role="alert">{error}</p>}
        <button className="button primary" type="submit">Start category sort</button>
      </form>
    </section>}
  </>;
}

export default function ReviewGamesPage() {
  const [params] = useSearchParams();
  const mode = params.get('mode') === 'sort' ? 'sort' : 'recall';
  const initialDeck = params.get('deck') ?? '';
  const course = params.get('course') ?? '';
  return <div className="page review-game">
    <p><Link className="button quiet back-link" to="/review">Back to Review</Link></p>
    <header className="workspace-page-head"><div>
      <span className="workspace-eyebrow">Free review games</span>
      <h1>{mode === 'sort' ? 'Category sort' : 'Typed recall'}</h1>
    </div></header>
    <nav data-tour="review-games" aria-label="Review game modes" className="session-actions">
      <Link className="button" aria-current={mode === 'recall' ? 'page' : undefined} to={scopedPath("/review/games?mode=recall", course)}>Typed recall</Link>
      <Link className="button" aria-current={mode === 'sort' ? 'page' : undefined} to={scopedPath("/review/games?mode=sort", course)}>Category sort</Link>
      <Link className="button" to={scopedPath("/review/matching", course)}>Matching game</Link>
    </nav>
    {mode === 'sort' ? <SortGame /> : <RecallGame key={course + ":" + initialDeck} initialDeck={initialDeck} course={course} />}
  </div>;
}
