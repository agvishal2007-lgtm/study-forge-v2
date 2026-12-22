import { scopedPath } from '../data/courseScope';
import { savedStudySource, savedStudySourceLabel, studySource } from '../data/readingCards';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { BulkPaste } from '../components/BulkPaste';
import { DeckReviewNote } from '../components/DeckReviewNote';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { parseCards } from '../data/pasteRules';
import { useStillHere } from '../components/useStillHere';
import {
  addCard, deleteCard, deleteDeck, getDeck, listCardProgress, listDeckCards, MAX_CARD_SIDE, updateCard, updateDeck,
} from '../data/flashcards';
import { describeCardDue, isDue, isWeak } from '../data/flashcardRules';
import { matchableCards, MIN_MATCH_PAIRS } from '../data/matchRules';
import { localNow } from '../data/plannerRules';
import { listAllCourses, listTopics } from '../data/store';
import type { Flashcard } from '../data/types';
import { useLive } from '../data/useLive';
import { courseExample } from '../data/courseExamples';
import { useSchoolWords } from '../data/schoolLevel';

function problemWith(front: string, back: string): string {
  if (!front.trim() || !back.trim()) return 'A card needs both a front and a back.';
  if (front.length > MAX_CARD_SIDE || back.length > MAX_CARD_SIDE) return `Each side can hold up to ${MAX_CARD_SIDE.toLocaleString()} characters.`;
  return '';
}

function CardEditor({ card, onDone }: { card: Flashcard; onDone: () => void }) {
  const [front, setFront] = useState(card.front);
  const [back, setBack] = useState(card.back);
  const [failure, setFailure] = useState('');
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const problem = problemWith(front, back);
    if (problem) {
      setFailure(problem);
      return;
    }
    try {
      await updateCard(card.id, front, back);
      onDone();
    } catch (error) {
      setFailure(`That wasn't saved, but your text is still here. ${(error as Error).message}`);
    }
  };
  return (
    <form className="card-form" onSubmit={(event) => void save(event)}>
      <label>Front<textarea aria-label="Front" value={front} onChange={(event) => setFront(event.target.value)} /></label>
      <label>Back<textarea aria-label="Back" value={back} onChange={(event) => setBack(event.target.value)} /></label>
      {failure && <p className="error" role="alert">{failure}</p>}
      <div className="session-actions">
        <button className="button primary" type="submit">Save card</button>
        <button className="button" type="button" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

export function DeckPage() {
  const words = useSchoolWords();
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { state: arrival } = useLocation();
  const cardsSaved = typeof arrival?.cardsSaved === 'number' ? arrival.cardsSaved : 0;
  const stillHere = useStillHere();
  const { data, error } = useLive(async () => {
    const [deck, cards, progress, courses] = await Promise.all([getDeck(id), listDeckCards(id), listCardProgress(), listAllCourses()]);
    return { deck, cards, progress, courses };
  }, [id]);
  const [front, setFront] = useState('');
  const [reviewNote, setReviewNote] = useState(false);
  const [back, setBack] = useState('');
  const [failure, setFailure] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [removeCard, setRemoveCard] = useState<Flashcard | null>(null);
  const [removeDeck, setRemoveDeck] = useState(false);
  const [editingDeck, setEditingDeck] = useState(false);
  const [deckName, setDeckName] = useState('');
  const [deckCourse, setDeckCourse] = useState('');
  const [deckTopic, setDeckTopic] = useState('');
  const frontBox = useRef<HTMLTextAreaElement>(null);
  const { data: topics } = useLive(() => (deckCourse ? listTopics(deckCourse) : Promise.resolve([])), [deckCourse]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (front.trim() || back.trim()) event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [front, back]);

  if (error) return <div className="page"><h1>Flashcards</h1><p className="error" role="alert">This deck couldn't be loaded. {error.message}</p></div>;
  if (!data) return <p className="page muted">Loading…</p>;
  const { deck, cards, progress, courses } = data;
  if (!deck) return <div className="page"><h1>This deck doesn't exist</h1><Link className="button" to="/cards">Go to Flashcards</Link></div>;
  const source = studySource(deck.sourceUrl);
  const today = localNow().date;
  const due = cards.filter((card) => isDue(progress.get(card.id), today)).length;
  const course = courses.find((entry) => entry.id === deck.courseId);

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    const problem = problemWith(front, back);
    setFailure(problem);
    if (problem) return;
    try {
      await addCard(deck.id, front, back);
      setFront('');
      setBack('');
      frontBox.current?.focus();
    } catch (problemSaving) {
      setFailure(`That card wasn't saved, but your text is still here. ${(problemSaving as Error).message}`);
    }
  };

  const saveDeck = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!deckName.trim()) {
      setFailure('Enter a name for the deck.');
      return;
    }
    try {
      await updateDeck(deck.id, { name: deckName, courseId: deckCourse || null, topicId: deckTopic || null });
      setFailure('');
      setEditingDeck(false);
    } catch (problem) {
      setFailure(`That wasn't saved. ${(problem as Error).message}`);
    }
  };

  return (
    <div className="page">
      <p><Link className="button quiet back-link" to="/cards">Back to Flashcards</Link></p>
      <header className="course-head">
        <h1>{deck.name}</h1>
        <div className="session-actions">
          <button className="text-button" onClick={() => {
            setDeckName(deck.name);
            setDeckCourse(deck.courseId ?? '');
            setDeckTopic(deck.topicId ?? '');
            setEditingDeck(true);
          }}>Edit deck</button>
        </div>
      </header>
      {cardsSaved > 0 && <p className="notice" role="status" data-testid="cards-saved">Saved {cardsSaved} {cardsSaved === 1 ? 'card' : 'cards'} to this deck. They’re ready to review.</p>}
      {source && <p>{savedStudySource(source) ? <Link to={source}>{savedStudySourceLabel(source)}</Link> : <a href={source} target="_blank" rel="noopener noreferrer">Open reading source</a>}</p>}
      {course && <p className="muted">{course.name}</p>}
      {editingDeck && (
        <form className="card-form" onSubmit={(event) => void saveDeck(event)}>
          <label>Deck name<input value={deckName} onChange={(event) => setDeckName(event.target.value)} /></label>
          <div className="form-row">
            <label>{words.Course}
              <select aria-label={words.Course} value={deckCourse} onChange={(event) => { setDeckCourse(event.target.value); setDeckTopic(''); }}>
                <option value="">No {words.course}</option>
                {courses.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
              </select>
            </label>
            {deckCourse && (topics?.length ?? 0) > 0 && (
              <label>Topic
                <select value={deckTopic} onChange={(event) => setDeckTopic(event.target.value)}>
                  <option value="">No topic</option>
                  {topics?.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
                </select>
              </label>
            )}
          </div>
          <div className="session-actions">
            <button className="button primary" type="submit">Save deck</button>
            <button className="button" type="button" onClick={() => setEditingDeck(false)}>Cancel</button>
          </div>
        </form>
      )}
      {/* Study buttons sit in an even grid, all the same size, instead of a row of mixed widths. */}
      <div className="session-actions deck-study-actions">
        {due > 0 && <Link className="button primary" to={`/cards/review?deck=${deck.id}`}>Review {due} due</Link>}
        {cards.length > 0 && <Link className="button" to={`/cards/review?deck=${deck.id}&mode=practice`}>Practice all</Link>}
        {cards.length > 0 && <Link className="button" to={`/study/learn?deck=${encodeURIComponent(deck.id)}`}>Learn this deck</Link>}
        {matchableCards(cards).length >= MIN_MATCH_PAIRS && <Link className="button" to={`/cards/${deck.id}/match`}>Match cards</Link>}
        {cards.some((card) => isWeak(progress.get(card.id))) && <Link className="button" to={`/cards/review?deck=${deck.id}&mode=weak`}>Practice weak cards</Link>}
        {cards.length > 0 && <Link className="button" to={`/study/create?deck=${encodeURIComponent(deck.id)}`}>Reuse these cards</Link>}
        {cards.length > 0 && <Link className="button" to={scopedPath(`/cards/combine?source=${encodeURIComponent(deck.id)}`, deck.courseId ?? "")}>Combine with other decks</Link>}
        {cards.length > 0 && !reviewNote && <button className="button" type="button" onClick={() => setReviewNote(true)}>Make a review note</button>}
      </div>
      {reviewNote && cards.length > 0 && <DeckReviewNote key={deck.id} deck={deck} cards={cards}
        weak={new Set(cards.filter((card) => isWeak(progress.get(card.id))).map((card) => card.id))}
        onClose={() => setReviewNote(false)} />}
      <section aria-labelledby="add-card-heading">
        <h2 id="add-card-heading">Add a card</h2>
        <p><Link className="button" to={`/cards/import?deck=${deck.id}`}>Make outline or fill-in-the-blank cards</Link></p>
        <form className="card-form" onSubmit={(event) => void add(event)}>
          <label>Front<textarea aria-label="Front" ref={frontBox} value={front} onChange={(event) => { setFront(event.target.value); setFailure(''); }} placeholder={courseExample(course?.name).front} /></label>
          <label>Back<textarea aria-label="Back" value={back} onChange={(event) => { setBack(event.target.value); setFailure(''); }} placeholder={courseExample(course?.name).back} /></label>
          {failure && <p className="error" role="alert">{failure}</p>}
          <div className="session-actions"><button className="button primary" type="submit">Add card</button></div>
        </form>
        <BulkPaste
          noun="card"
          plural="cards"
          testId="paste-cards"
          example={'Asset - something the business owns\nLiability - something the business owes\n\nor\n\nQ: What is equity?\nA: Assets minus liabilities'}
          parse={parseCards}
          describe={(card) => `${card.front} → ${card.back}`}
          onAdd={async (found) => {
            for (const card of found) await addCard(deck.id, card.front.slice(0, MAX_CARD_SIDE), card.back.slice(0, MAX_CARD_SIDE));
          }}
        />
      </section>
      <section aria-labelledby="cards-heading">
        <h2 id="cards-heading">Cards ({cards.length})</h2>
        {cards.length === 0 && <p className="muted">No cards yet.</p>}
        <ul className="planner-list">
          {cards.map((card) => {
            const state = progress.get(card.id);
            const original = studySource(card.sourceUrl);
            if (editing === card.id) return <li key={card.id} className="planner-row"><CardEditor card={card} onDone={() => setEditing(null)} /></li>;
            return (
              <li key={card.id} className="planner-row card-row" data-testid="card-row">
                <div className="planner-main">
                  <span className="card-text"><strong>{card.front}</strong></span>
                  <span className="card-text">{card.back}</span>
                  {original && (savedStudySource(original) ? <Link to={original}>{savedStudySourceLabel(original)}</Link> : <a href={original} target="_blank" rel="noopener noreferrer">Open reading source</a>)}
                  <span className="muted file-meta">{describeCardDue(state, today)}{isWeak(state) ? ', weak' : ''}</span>
                </div>
                <div className="planner-actions">
                  <button className="button" onClick={() => setEditing(card.id)} aria-label={`Edit ${card.front}`}>Edit</button>
                  <button className="text-button danger-text" onClick={() => setRemoveCard(card)} aria-label={`Delete ${card.front}`}>Delete</button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      {removeCard && (
        <ConfirmDialog
          title="Delete this card?"
          confirmLabel="Delete card"
          onCancel={() => setRemoveCard(null)}
          onConfirm={async () => {
            const target = removeCard;
            setRemoveCard(null);
            await deleteCard(target.id).catch((problem: Error) => setFailure(`It wasn't deleted. ${problem.message}`));
          }}
        >
          <p>This permanently removes the card and its review history.</p>
        </ConfirmDialog>
      )}
      {/* Delete sits at the end of the deck, not at the top beside Edit deck. */}
      <p className="session-actions deck-delete"><button className="text-button danger-text" onClick={() => setRemoveDeck(true)}>Delete deck</button></p>
      {removeDeck && (
        <ConfirmDialog
          title={`Delete ${deck.name}?`}
          confirmLabel="Delete deck"
          onCancel={() => setRemoveDeck(false)}
          onConfirm={async () => {
            setRemoveDeck(false);
            try {
              await deleteDeck(deck.id);
              if (stillHere.current) navigate('/cards', { replace: true });
            } catch (problem) {
              setFailure(`It wasn't deleted. ${(problem as Error).message}`);
            }
          }}
        >
          <p>The deck, its {cards.length === 1 ? '1 card' : `${cards.length} cards`} and their review history go to Trash together. You can restore them from there.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
