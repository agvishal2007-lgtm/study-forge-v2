import { ReviewCreateLink, ReviewViewLinks } from '../components/WorkspaceViewLinks';
import { useSchoolWords } from '../data/schoolLevel';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { createDeck, listCardProgress, listCards, listDecks } from '../data/flashcards';
import { matchableCards, MIN_MATCH_PAIRS } from '../data/matchRules';
import { isDue, isWeak } from '../data/flashcardRules';
import { localNow } from '../data/plannerRules';
import { listAllCourses } from '../data/store';
import { matchesCourseScope, scopedPath } from '../data/courseScope';
import { useLive } from '../data/useLive';
import './ReadingActions.css';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

export function FlashcardsPage() {
  const words = useSchoolWords();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const courseId = params.get('course') ?? '';
  const setCourseId = (id: string) => setParams(current => {
    const updated = new URLSearchParams(current);
    if (id) updated.set('course', id); else updated.delete('course');
    return updated;
  });
  const [name, setName] = useState('');
  const [failure, setFailure] = useState('');
  const { data, error } = useLive(async () => {
    const [decks, cards, progress, courses] = await Promise.all([listDecks(), listCards(), listCardProgress(), listAllCourses()]);
    return { decks, cards, progress, courses };
  });
  if (error) return <div className="page"><h1>Flashcards</h1><p className="error" role="alert">Your flashcards couldn't be loaded. {error.message}</p></div>;
  if (!data) return <p className="page muted">Loading…</p>;
  const today = localNow().date;
  const shown = data.decks.filter(deck => matchesCourseScope(deck.courseId, courseId));
  const shownIds = new Set(shown.map(deck => deck.id));
  const shownCards = data.cards.filter(card => shownIds.has(card.deckId));
  const allDue = shownCards.filter(card => isDue(data.progress.get(card.id), today)).length;
  const scopedCourse = data.courses.find(course => course.id === courseId);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setFailure('Enter a name for the deck.');
      return;
    }
    try {
      const deck = await createDeck(name, courseId && courseId !== 'none' ? courseId : null, null);
      navigate(`/cards/${deck.id}`);
    } catch (problem) {
      setFailure(`The deck wasn't created. ${(problem as Error).message}`);
    }
  };

  return (
    <div className="page">
      {/* The tab strip sits above the title, as on every other workspace page. */}
      <ReviewViewLinks active="cards" courseId={courseId} showCreate={false} />
      <header className="workspace-page-head">
        <div><span className="workspace-eyebrow">Review</span><h1>Flashcards</h1>
          <p className="muted">Review cards that are due or build a deck from your material.</p>
          {scopedCourse && <p className="muted small">Showing decks for <Link to={`/courses/${encodeURIComponent(scopedCourse.id)}`}>{scopedCourse.name}</Link>.</p>}</div>
        {allDue > 0 && <Link className="button primary" to={scopedPath("/cards/review", courseId)} data-testid="review-all">Review {plural(allDue, 'card')} due</Link>}
      </header>
      <ReviewCreateLink active="cards" courseId={courseId} />
      {(data.decks.length > 0 || courseId) && (
        <label className="search">Show
          <select aria-label="Show" value={courseId} onChange={(event) => setCourseId(event.target.value)}>
            <option value="">All {words.courses}</option>
            {data.courses.filter((course) => course.status !== 'trashed').map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
            <option value="none">No {words.course}</option>
          </select>
        </label>
      )}
      {shownCards.length > 0 && allDue === 0 && <p className="workspace-inline-help" data-testid="nothing-due">Nothing due today.</p>}
      <form className="inline-form" onSubmit={(event) => void create(event)} data-tour="new-deck">
        <label>New deck<input value={name} onChange={(event) => { setName(event.target.value); setFailure(''); }} placeholder="Chapter 3 terms" /></label>
        <button className={allDue > 0 ? "button" : "button primary"} type="submit">Create deck</button>
      </form>
      <nav className="reading-actions" aria-label="Flashcard tools"><Link className="button" to={scopedPath("/cards/import?reading=1", courseId === "none" ? "" : courseId)}>Make flashcards from a reading</Link><Link className="button" to={scopedPath("/cards/combine", courseId)}>Combine flashcard decks</Link></nav>
      {failure && <p className="error" role="alert">{failure}</p>}
      {data.decks.length === 0 && <p className="muted planner-empty">No decks yet. Name your first one above, then add cards to it.</p>}
      {data.decks.length > 0 && shown.length === 0 && <p className="muted planner-empty">No decks for this course.</p>}
      <ul className="planner-list">
        {shown.map((deck) => {
          const course = data.courses.find((entry) => entry.id === deck.courseId);
          const cards = data.cards.filter((card) => card.deckId === deck.id);
          const due = cards.filter((card) => isDue(data.progress.get(card.id), today)).length;
          const weak = cards.filter((card) => isWeak(data.progress.get(card.id))).length;
          return (
            <li key={deck.id} className="planner-row" data-testid="deck-row" style={{ '--spine': course?.color ?? 'var(--line)' } as React.CSSProperties}>
              <div className="planner-main">
                <Link to={`/cards/${deck.id}`}>{deck.name}</Link>
                <span className="planner-due">{plural(cards.length, 'card')}, {due} due{weak > 0 ? `, ${weak} weak` : ''}</span>
                {course && <span className="muted file-meta">{course.name}</span>}
              </div>
              <div className="planner-actions">
                {due > 0 && <Link className="button" to={`/cards/review?deck=${deck.id}`} aria-label={`Review ${deck.name}`}>Review</Link>}
                {matchableCards(cards).length >= MIN_MATCH_PAIRS && <Link className="button" to={`/cards/${deck.id}/match`} aria-label={`Match cards in ${deck.name}`}>Match</Link>}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
