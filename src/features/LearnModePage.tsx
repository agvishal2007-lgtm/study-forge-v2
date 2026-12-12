import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { listDeckCards, listDecks } from '../data/flashcards';
import { advanceLearnRound, learnChoices, learnedExplanation, matchesLearnAnswer, LEARN_GROUP_SIZE, startLearnRound, usableLearnCards, type LearnAction, type LearnCard } from '../data/learnMode';
import { savedStudySource, savedStudySourceLabel, studySource } from '../data/readingCards';
import { useLive } from '../data/useLive';
import './LearnModePage.css';

type LearnSession = { title: string; cards: LearnCard[] };

function Source({ url }: { url?: string }) {
  const target = studySource(url);
  if (!target) return null;
  return <p>{savedStudySource(target)
    ? <Link to={target} target="_blank" rel="noopener noreferrer">{savedStudySourceLabel(target)} (new tab)</Link>
    : <a href={target} target="_blank" rel="noopener noreferrer">Open original source (new tab)</a>}</p>;
}

function LearnRound({ session, onExit }: { session: LearnSession; onExit: () => void }) {
  const { cards } = session;
  const [group, setGroup] = useState(() => cards.slice(0, LEARN_GROUP_SIZE));
  const [offset, setOffset] = useState(0);
  const [repeatMissed, setRepeatMissed] = useState(false);
  const [round, setRound] = useState(() => startLearnRound(group));
  const [picked, setPicked] = useState('');
  const [typed, setTyped] = useState('');
  const [checked, setChecked] = useState(false);
  const [paused, setPaused] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const result = useRef<HTMLDivElement>(null);
  const task = round.queue[0];
  const ideaIndex = group.findIndex(item => item.id === task?.id);
  const card = group[ideaIndex];
  const options = useMemo(() => card && task?.step !== 'recall' ? learnChoices(card, cards) : [], [card, task?.step, cards]);
  const showAnswer = task?.step === 'teach' || checked;
  useEffect(() => {
    if (checked && !paused) result.current?.focus();
    else heading.current?.focus();
  }, [task, checked, paused]);

  const clearResponse = () => { setPicked(''); setTyped(''); setChecked(false); };
  const go = (action: LearnAction) => {
    setRound(advanceLearnRound(round, action, options.length >= 3));
    clearResponse();
  };
  const begin = (next: LearnCard[], review: boolean) => {
    setGroup(next);
    setRepeatMissed(review);
    setRound(startLearnRound(next));
    setPaused(false);
    clearResponse();
  };

  if (paused || !task || !card) return <section className="learn-panel" aria-label="Learn round summary">
    <h2 ref={heading} tabIndex={-1}>{paused ? 'Paused for now' : repeatMissed ? 'Extra practice complete' : 'Group complete'}</h2>
    <p>You recalled {round.recalled.length} of {group.length} {group.length === 1 ? 'prompt' : 'prompts'} in this group.</p>
    {round.missed.length > 0 && <p>{round.missed.length} {round.missed.length === 1 ? 'prompt needed' : 'prompts needed'} another look.</p>}
    <div className="session-actions">
      {paused ? <button className="button primary" type="button" onClick={() => setPaused(false)}>Resume this round</button> : <>
        {offset + LEARN_GROUP_SIZE < cards.length && <button className="button primary" type="button" onClick={() => {
          const next = offset + LEARN_GROUP_SIZE;
          setOffset(next);
          begin(cards.slice(next, next + LEARN_GROUP_SIZE), false);
        }}>Learn the next group</button>}
        {round.missed.length > 0 && <button className="button" type="button" onClick={() => begin(group.filter(item => round.missed.includes(item.id)), true)}>Revisit missed prompts</button>}
      </>}
      <button className="button" type="button" onClick={onExit}>Choose other material</button>
    </div>
  </section>;

  const correct = picked === card.id;
  const recallMatch = task.step === 'recall' && checked && matchesLearnAnswer(typed, card.back);
  return <section className="learn-panel" aria-label="Guided Learn round">
    <p role="status" className="muted">Group {Math.floor(offset / LEARN_GROUP_SIZE) + 1} of {Math.ceil(cards.length / LEARN_GROUP_SIZE)} · {round.recalled.length} of {group.length} recalled</p>
    <p className="muted small">{repeatMissed ? 'Retry' : 'Idea'} {ideaIndex + 1} of {group.length}</p>
    <h2 ref={heading} tabIndex={-1}>{task.step === 'teach' ? 'Study the idea' : task.step === 'recognize' ? 'Choose the answer' : 'Recall it without choices'}</h2>
    <p className="learn-prompt"><strong>{card.front}</strong></p>
    {task.step === 'teach' && <p className="muted small">Read the idea first. Try explaining it in your own words before moving on.</p>}
    {task.step === 'recognize' && !checked && <form onSubmit={event => { event.preventDefault(); if (picked) setChecked(true); }}>
      <div className="learn-options" role="group" aria-label="Answer choices">
        {options.map(option => <button className="button" type="button" key={option.id} aria-pressed={picked === option.id}
          onClick={() => setPicked(option.id)}>{option.back}</button>)}
      </div>
      <div className="session-actions"><button className="button primary" type="submit" disabled={!picked}>Check choice</button>
        <button className="button" type="button" onClick={() => setChecked(true)}>I’m not sure</button></div>
    </form>}
    {task.step === 'recall' && <>
      <form onSubmit={event => { event.preventDefault(); if (typed.trim()) setChecked(true); }}>
        <label>Your answer<textarea rows={3} maxLength={4000} value={typed} readOnly={checked} onChange={event => setTyped(event.target.value)} /></label>
        {!checked && <div className="session-actions"><button className="button primary" type="submit" disabled={!typed.trim()}>Compare with saved answer</button>
          <button className="button" type="button" onClick={() => setChecked(true)}>I don’t know yet</button></div>}
      </form>
    </>}
    {showAnswer && <div ref={result} tabIndex={-1} className="learn-answer">
      {task.step === 'recognize' && <p role="status">{correct ? 'That’s right. Next, try recalling it without choices.' : 'Not quite. Read the answer and try this idea again later in the round.'}</p>}
      <h3>{task.step === 'teach' ? 'What to remember' : 'Saved answer'}</h3>
      <p className="learn-prompt">{task.step === 'teach' ? learnedExplanation(card) : card.back}</p>
      <Source url={card.sourceUrl} />
      {recallMatch && <p role="status">Correct. Your answer matches the saved material.</p>}
      {task.step === 'recall' && typed.trim() && !recallMatch && <p role="status">Your wording differs from the saved answer. Compare the meaning; Study Forge can’t reliably mark a paraphrase right or wrong.</p>}
      <div className="session-actions">
        {task.step === 'teach' && <button className="button primary" type="button" onClick={() => go('learned')}>Continue</button>}
        {task.step === 'recognize' && <button className="button primary" type="button" onClick={() => go(correct ? 'recognized' : 'retry')}>Continue</button>}
        {task.step === 'recall' && <>{typed.trim() && <button className="button primary" type="button" onClick={() => go('recalled')}>{recallMatch ? 'Continue' : 'I recalled it'}</button>}
          <button className="button" type="button" onClick={() => go('retry')}>Practice it again</button></>}
      </div>
    </div>}
    <div className="session-actions"><button className="button" type="button" onClick={() => setPaused(true)}>Pause round</button></div>
  </section>;
}

export default function LearnModePage() {
  const [params] = useSearchParams();
  const { state } = useLocation();
  return <LearnModeSetup key={params.toString()} initialDeck={params.get('deck') ?? ''} initial={state?.learn as LearnSession | undefined} />;
}

function LearnModeSetup({ initialDeck, initial }: { initialDeck: string; initial?: LearnSession }) {
  const { data: decks, error } = useLive(listDecks);
  const [deck, setDeck] = useState(initialDeck);
  const [session, setSession] = useState<LearnSession | undefined>(() => initial?.cards.length
    ? { ...initial, cards: usableLearnCards(initial.cards) } : undefined);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const selected = decks?.find(entry => entry.id === deck);
  async function start() {
    if (!selected || busy) return;
    setFailure('');
    setBusy(true);
    try {
      const cards = usableLearnCards(await listDeckCards(selected.id));
      if (!cards.length) setFailure('This deck has no complete cards to learn from.');
      else setSession({ title: selected.name, cards });
    } catch { setFailure('Couldn’t open that deck. Try again.'); }
    finally { setBusy(false); }
  }
  return <div className="page learn-mode"><header className="workspace-page-head"><div>
    <span className="workspace-eyebrow">Learn &amp; Capture</span><h1>Guided Learn</h1>
    <p>Learn from your selected notes or flashcards. Study Forge checks choices and exact written matches against that material, never the web. Missed prompts come back later.</p>
    <p className="muted small">Untimed practice. Your flashcards, notes, grades, and review schedule stay unchanged. Round progress stays on this page.</p>
  </div></header>
  {session?.cards.length ? <><p><strong>{session.title}</strong></p><LearnRound session={session} onExit={() => setSession(undefined)} /></> : <>
    <section className="learn-panel" aria-label="Choose a Learn source">
      <h2>Choose what to learn</h2>
      <p>Read each idea, check your understanding with choices when available, then recall the answer without choices.</p>
      <form onSubmit={event => { event.preventDefault(); void start(); }}>
        <label>Flashcard deck<select value={deck} onChange={event => setDeck(event.target.value)} disabled={busy}>
          <option value="">Choose a deck</option>
          {decks?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        {(failure || error) && <p className="error" role="alert">{failure || 'Your decks couldn’t be loaded.'}</p>}
        <div className="session-actions">
          <button className="button primary" type="submit" disabled={!selected || busy}>{busy ? 'Opening the deck…' : 'Start learning this deck'}</button>
          <Link className="button" to="/study/create?output=learn">Learn from notes or readings</Link>
        </div>
      </form>
    </section>
  </>}</div>;
}
