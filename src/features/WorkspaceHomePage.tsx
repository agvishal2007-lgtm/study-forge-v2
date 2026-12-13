import { Link } from 'react-router-dom';
import { getLastBackupAt } from '../data/backup';
import { useDisplayPrefs } from '../data/displayPrefs';
import { getDb } from '../data/db';
import { allowsAccounts, showsExamTools, useSchool } from '../data/schoolLevel';
import { useLive } from '../data/useLive';
import { listCardProgress, listCards } from '../data/flashcards';
import { isDue } from '../data/flashcardRules';
import { localNow } from '../data/plannerRules';
import './WorkspaceHomePage.css';

type Workspace = 'learn' | 'review' | 'manage';
type Shortcut = { title: string; description: string; action: string; to: string; detail?: string };

const title = { learn: 'Learn & Capture', review: 'Review', manage: 'Manage' };
const intro = {
  learn: 'Take notes or record first. When you have material, turn it into something you can study.',
  review: 'Pick a deck or practice set you’ve already saved, or try a study game.',
  manage: 'Change your settings, get help, or make a copy of your work.',
};
const plural = (amount: number, single: string, multiple = single + 's') => amount + ' ' + (amount === 1 ? single : multiple);
const backupDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export function WorkspaceHomePage({ workspace }: { workspace: Workspace }) {
  const { level } = useSchool();
  const simple = useDisplayPrefs().workspaceView === 'simple';
  const { data } = useLive(async () => {
    if (workspace === 'learn') return { lessons: await (await getDb()).count('lessons') };
    if (workspace === 'review') {
      const db = await getDb();
      const [decks, sets, cards, progress, notes] = await Promise.all([db.count('decks'), db.count('practiceSets'), listCards(), listCardProgress(), db.count('notes')]);
      // The same count Today shows, so Review never says "1 saved deck" while cards are waiting.
      const today = localNow().date;
      const due = cards.filter((card) => isDue(progress.get(card.id), today)).length;
      return { decks, sets, due, notes };
    }
    return { lastBackup: await getLastBackupAt() };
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
  ] : workspace === 'review' ? [
    data?.due ? { title: 'Review your cards', description: plural(data.due, 'card is', 'cards are') + ' due today. A short review keeps them from piling up.',
      action: 'Review ' + plural(data.due, 'due card'), to: '/cards/review', detail: data.decks ? plural(data.decks, 'saved deck') : undefined }
    : { title: 'Review your cards', description: 'Revisit one deck or combine existing decks to study together.',
      action: 'Open Flashcards', to: '/cards', detail: data?.decks === undefined ? undefined : data.decks ? plural(data.decks, 'saved deck') + ' · nothing due today' : 'No saved decks yet' },
    // With no decks yet, the first step is making one, and Matching has nothing to match.
    ...(data?.decks === 0 && data.notes > 0 ? [{ title: 'Make flashcards from your notes', description: 'Pick notes you’ve written and turn them into a deck to review.',
      action: 'Make flashcards', to: '/study/create' }] : []),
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
  ] : [
    { title: 'Change settings', description: 'Change your appearance, school setup, or other preferences.',
      action: 'Open Settings', to: '/settings' },
    ...(allowsAccounts(level) ? [{ title: 'Connect school services', description: 'Manage optional Google Classroom and Calendar connections.',
      action: 'Manage connections', to: '/settings/account?go=school-connections' }] : []),
    { title: 'Back up or restore', description: 'Save a copy of your work, or restore an existing backup.',
      action: 'Open backups', to: '/settings/account?go=backup',
      detail: data?.lastBackup === undefined ? undefined : data.lastBackup === null || !Number.isFinite(data.lastBackup) ? 'No backup date saved on this device' : 'Last backup: ' + backupDate.format(data.lastBackup) },
    { title: 'Find something you deleted', description: 'Find and restore recently deleted items.',
      action: 'Open Trash', to: '/trash' },
    { title: 'Set up offline study', description: 'Install Study Forge or prepare a study pack for this device.',
      action: 'Open install and offline', to: '/settings/install' },
    { title: 'Learn how Study Forge works', description: 'Practice with Academy lessons without changing your own work.',
      action: 'Open Academy', to: '/help' },
  ];

  const essentials = workspace === 'learn' ? ['/notes', '/record', '/study/create']
    // In order of preference: with no decks yet, Matching drops out and making cards or another game fills its place.
    : workspace === 'review' ? ['/cards', '/cards/review', '/practice', '/review/matching', '/study/create', '/review/games']
    : ['/settings', '/help', '/settings/account?go=backup'];
  const primary = simple ? essentials.flatMap(to => shortcuts.filter(shortcut => shortcut.to === to)).slice(0, 3) : shortcuts;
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
        </div>
      </header>
      {renderCards(primary)}
      {more.length > 0 && <details className="workspace-home-more">
          <summary>More {workspace === 'learn' ? 'learning tools' : workspace === 'review' ? 'review tools' : 'settings and tools'}</summary>
          {renderCards(more)}
      </details>}
    </div>
  );
}
