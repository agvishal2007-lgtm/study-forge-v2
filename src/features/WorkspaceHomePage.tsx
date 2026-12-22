import { Link } from 'react-router-dom';
import { useDisplayPrefs } from '../data/displayPrefs';
import { getDb } from '../data/db';
import { listLessons } from '../data/guided';
import { listNotes } from '../data/notes';
import { showsExamTools, useSchool } from '../data/schoolLevel';
import { useLive } from '../data/useLive';
import { listCardProgress, listCards, listDecks } from '../data/flashcards';
import { isDue, isWeak } from '../data/flashcardRules';
import { localNow } from '../data/plannerRules';
import { lastDays, streaksFrom, totalsByDay } from '../data/progressRules';
import { listStudyDays } from '../data/studyLog';
import { formatDay } from '../data/dateFormat';
import './WorkspaceHomePage.css';

type Workspace = 'learn' | 'review';
type Recent = { id: string; kind: string; title: string; to: string; at: number };
type Shortcut = { title: string; description: string; action: string; to: string; detail?: string };

const title = { learn: 'Learn & Capture', review: 'Review' };
const intro = {
  learn: 'Take notes or record first. When you have material, turn it into something you can study.',
  review: 'Pick a deck or practice set you’ve already saved, or try a study game.',
};
const plural = (amount: number, single: string, multiple = single + 's') => amount + ' ' + (amount === 1 ? single : multiple);

const weekdayLetter = (date: string) => formatDay(date, { weekday: 'narrow' });

export function WorkspaceHomePage({ workspace }: { workspace: Workspace }) {
  const { level } = useSchool();
  const simple = useDisplayPrefs().workspaceView === 'simple';
  const { data } = useLive(async () => {
    const db = await getDb();
    if (workspace === 'learn') {
      const [notes, lessons, recordings] = await Promise.all([listNotes(), listLessons(), db.getAll('recordings')]);
      const recent: Recent[] = [
        ...notes.map((note) => ({ id: note.id, kind: 'Note', title: note.title || 'Untitled note', to: `/notes/${note.id}`, at: note.updatedAt })),
        ...lessons.map((lesson) => ({ id: lesson.id, kind: 'Lesson', title: lesson.title, to: `/study/lessons/${lesson.id}`, at: lesson.createdAt })),
      ].sort((a, b) => b.at - a.at).slice(0, 4);
      return { lessons: lessons.length, noteCount: notes.length, recordings: recordings.length, recent };
    }
    const [deckList, sets, cards, progress, noteList] = await Promise.all([listDecks(), db.count('practiceSets'), listCards(), listCardProgress(), listNotes()]);
    const decks = deckList.length;
    const notes = noteList.length;
    // The same count Today shows, so Review never says "1 saved deck" while cards are waiting.
    const today = localNow().date;
    const waiting = cards.filter((card) => isDue(progress.get(card.id), today));
    const due = waiting.length;
    // Where the waiting cards are, so one deck can be done on its own.
    const dueDecks = deckList.map((deck) => ({ id: deck.id, name: deck.name, count: waiting.filter((card) => card.deckId === deck.id).length }))
      .filter((deck) => deck.count > 0).sort((a, b) => b.count - a.count).slice(0, 4);
    const weak = cards.filter((card) => isWeak(progress.get(card.id))).length;
    const newestNotes = [...noteList].sort((a, b) => b.updatedAt - a.updatedAt).filter((note) => note.body.trim()).slice(0, 3);
    const reviewDays = new Set([...totalsByDay(await listStudyDays())].filter(([, totals]) => totals.cards > 0).map(([date]) => date));
    return { decks, sets, due, notes, streak: streaksFrom(reviewDays, today).current, best: streaksFrom(reviewDays, today).longest, reviewedToday: reviewDays.has(today),
      dueDecks, weak, newestNotes, week: lastDays(today, 7).reverse().map((date) => ({ date, done: reviewDays.has(date) })) };
  }, [workspace]);
  const shortcuts: Shortcut[] = workspace === 'learn' ? [
    { title: 'Take class notes', description: 'Start a note, pick a template, or reopen notes you’ve saved.',
      action: 'Go to Notes', to: '/notes' },
    { title: 'Record a lecture', description: 'Mark important moments and type notes without stopping the recording.',
      action: 'Open recorder', to: '/record' },
    { title: 'Make study materials', description: 'Choose readings, notes, or transcripts to make flashcards, practice questions, notes, or a podcast.',
      action: 'Create from study materials', to: '/study/create' },
    { title: 'Saved lessons', description: 'Open lessons you’ve saved or pick up a lesson you’ve already started.',
      action: 'Open Study', to: '/study', detail: data?.lessons === undefined ? undefined : data.lessons ? plural(data.lessons, 'saved lesson') : 'No saved lessons yet' },
    { title: 'Learn from notes or cards', description: 'Study from your existing materials, then recall what you learned. No new deck needed.',
      action: 'Open Guided Learn', to: '/study/learn' },
  ] : [
    data?.due ? { title: 'Review your cards', description: plural(data.due, 'card is', 'cards are') + ' due today. A short review keeps them from piling up.',
      action: 'Review ' + plural(data.due, 'due card'), to: '/cards/review', detail: data.decks ? plural(data.decks, 'saved deck') : undefined }
    : { title: 'Review your cards', description: 'Revisit one deck or combine existing decks to study together.',
      action: 'Open Flashcards', to: '/cards', detail: data?.decks === undefined ? undefined : data.decks ? plural(data.decks, 'saved deck') + ' · nothing due today' : 'No saved decks yet' },
    // With no decks yet, the first step is making one, and Matching has nothing to match.
    ...(data?.decks === 0 && data.notes > 0 ? [{ title: 'Make flashcards from your notes', description: 'Pick notes you’ve written and turn them into a deck to review.',
      action: 'Make flashcards', to: '/study/create?output=cards' }] : []),
    // Shown only once a deck is confirmed, so the card never appears and then vanishes while loading.
    ...(!data?.decks ? [] : [{ title: 'Play a matching game', description: 'Choose a flashcard deck and pair its prompts with answers.',
      action: 'Open Matching', to: '/review/matching' }]),
    { title: 'Try another study game', description: 'Type an answer before revealing it, or sort your own examples into groups.',
      action: 'More study games', to: '/review/games' },
    { title: 'Answer practice questions', description: 'Try questions without your notes and go back to what you missed.',
      action: 'Open Practice', to: '/practice', detail: data?.sets === undefined ? undefined : data.sets ? plural(data.sets, 'saved practice set') : 'No saved practice sets yet' },
    ...(showsExamTools(level) ? [{ title: 'Prepare for an exam', description: 'Find practice gaps or try a timed mock exam.',
      action: 'Open Exam Hall', to: '/exams' }] : []),
    { title: 'See your progress', description: 'Look back at your study time and practice history.',
      action: 'View progress', to: '/progress' },
  ];

  const essentials = workspace === 'learn' ? ['/notes', '/record', '/study/create']
    // In order of preference: with no decks yet, Matching drops out and making cards or another game fills its place.
    : ['/cards', '/cards/review', '/practice', '/review/matching', '/study/create?output=cards', '/review/games'];
  // The bar above already opens these. Once there's saved work, what was open last is more use than the same links again.
  const inBar = new Set([...(data?.noteCount ? ['/notes'] : []), ...(data?.recordings ? ['/record'] : []), ...(data?.lessons ? ['/study'] : [])]);
  const recent = workspace === 'learn' ? data?.recent ?? [] : [];
  const primary = simple ? essentials.flatMap(to => shortcuts.filter(shortcut => shortcut.to === to)).slice(0, 3) : shortcuts.filter(shortcut => workspace !== 'learn' || !inBar.has(shortcut.to));
  const more = simple ? shortcuts.filter(shortcut => !primary.includes(shortcut)) : [];
  const renderCards = (items: Shortcut[]) => <ul className="workspace-home-grid" role="list">
    {items.map(shortcut => <li className="workspace-home-card" key={shortcut.to}>
      <h2>{shortcut.title}</h2>
      <p className="muted">{shortcut.description}</p>
      {shortcut.detail && <p className="workspace-home-detail">{shortcut.detail}</p>}
      <div className="workspace-home-actions"><Link className="button" to={shortcut.to}>{shortcut.action}</Link></div>
    </li>)}
  </ul>;

  return (
    <div className="page workspace-home" data-testid={'workspace-home-' + workspace}>
      <header className="workspace-home-header workspace-page-head">
        <div>
          <span className="workspace-eyebrow">Workspace home</span>
          <h1>{title[workspace]}</h1>
          <p className="muted">{intro[workspace]}</p>
          {(data?.streak ?? 0) > 1 && <p className="review-streak" data-testid="review-streak">You’ve reviewed cards {data?.streak} days in a row.{!data?.reviewedToday && Boolean(data?.due) && ' Review one today to keep it going.'}{(data?.best ?? 0) > (data?.streak ?? 0) && ` Your best is ${data?.best} days.`}</p>}
        </div>
      </header>
      {workspace === 'review' && Boolean(data?.decks) && (Boolean(data?.due) || Boolean(data?.weak) || data?.week?.some((day) => day.done)) && <section aria-labelledby="review-now" data-testid="review-now" className="workspace-recent">
        <h2 id="review-now">Right now</h2>
        {data?.week?.some((day) => day.done) && <ol className="review-week" aria-label="Card reviews in the last seven days">
          {data.week.map((day) => <li key={day.date} data-done={day.done || undefined}>
            <span aria-hidden="true">{weekdayLetter(day.date)}</span>
            <span className="sr-only">{formatDay(day.date, { weekday: 'long' })}: {day.done ? 'reviewed' : 'no review'}</span>
          </li>)}
        </ol>}
        {Boolean(data?.due) && <p className="muted">About {Math.max(1, Math.round((data?.due ?? 0) / 4))} min to clear {plural(data?.due ?? 0, 'card')}.</p>}
        <ul role="list">
          {(data?.dueDecks?.length ?? 0) > 1 && data?.dueDecks?.map((deck) => <li key={deck.id}><Link to={`/cards/review?deck=${encodeURIComponent(deck.id)}`}>{deck.name}</Link><span className="muted small">{deck.count} due</span></li>)}
          {Boolean(data?.weak) && <li><Link to="/cards/review?mode=weak">Practice your weak cards</Link><span className="muted small">{plural(data?.weak ?? 0, 'card')} you keep missing</span></li>}
        </ul>
      </section>}
      {workspace === 'review' && Boolean(data?.decks) && Boolean(data?.newestNotes?.length) && <section aria-labelledby="notes-to-cards" data-testid="notes-to-cards" className="workspace-recent">
        <h2 id="notes-to-cards">Turn a recent note into cards</h2>
        <ul role="list">{data?.newestNotes?.map((note) => <li key={note.id}><Link to={`/cards/import?reading=1&note=${encodeURIComponent(note.id)}`}>{note.title || 'Untitled note'}</Link><span className="muted small">Make cards from it</span></li>)}</ul>
      </section>}
      {recent.length > 0 && <section aria-labelledby="workspace-recent" data-testid="workspace-recent" className="workspace-recent">
        <h2 id="workspace-recent">Pick up where you left off</h2>
        <ul role="list">{recent.map((item) => <li key={item.id}><Link to={item.to}>{item.title}</Link><span className="muted small">{item.kind}</span></li>)}</ul>
      </section>}
      {renderCards(primary)}
      {more.length > 0 && <details className="workspace-home-more">
          <summary>More {workspace === 'learn' ? 'learning tools' : 'review tools'}</summary>
          {renderCards(more)}
      </details>}
    </div>
  );
}
