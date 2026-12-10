import { Link } from 'react-router-dom';
import { getLastBackupAt } from '../data/backup';
import { getDb } from '../data/db';
import { allowsAccounts, showsExamTools, useSchool } from '../data/schoolLevel';
import { useLive } from '../data/useLive';
import './WorkspaceHomePage.css';

type Workspace = 'learn' | 'review' | 'manage';
type Shortcut = { title: string; description: string; action: string; to: string; detail?: string };

const title = { learn: 'Learn & Capture', review: 'Review', manage: 'Manage' };
const intro = {
  learn: 'Pick up a lesson, capture what you’re learning, or turn your materials into something you can study.',
  review: 'Recall what you know, practice what needs work, and pick up where you left off.',
  manage: 'Make Study Forge work the way you like and keep your work safe.',
};
const plural = (amount: number, single: string, multiple = single + 's') => amount + ' ' + (amount === 1 ? single : multiple);
const backupDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export function WorkspaceHomePage({ workspace }: { workspace: Workspace }) {
  const { level } = useSchool();
  const { data } = useLive(async () => {
    if (workspace === 'learn') return { lessons: await (await getDb()).count('lessons') };
    if (workspace === 'review') {
      const db = await getDb();
      const [decks, sets] = await Promise.all([db.count('decks'), db.count('practiceSets')]);
      return { decks, sets };
    }
    return { lastBackup: await getLastBackupAt() };
  }, [workspace]);
  const shortcuts: Shortcut[] = workspace === 'learn' ? [
    { title: 'Work through a lesson', description: 'Learn a topic in steps and check your understanding.',
      action: 'Open Study', to: '/study', detail: data?.lessons === undefined ? undefined : data.lessons ? plural(data.lessons, 'saved lesson') : 'Ready for your first lesson' },
    { title: 'Learn your material', description: 'Study an idea first, then practice it with fewer clues. Missed prompts come back later.',
      action: 'Open Guided Learn', to: '/study/learn' },
    { title: 'Capture your ideas', description: 'Write class notes, find something you saved, or bring notes together.',
      action: 'Go to Notes', to: '/notes' },
    { title: 'Record a lecture', description: 'Pin moments as you go without pausing the recording.',
      action: 'Open recorder', to: '/record' },
    { title: 'Turn sources into study material', description: 'Use readings, notes, or transcripts to make something new to study.',
      action: 'Create from study materials', to: '/study/create' },
  ] : workspace === 'review' ? [
    { title: 'Review your cards', description: 'Revisit one deck or combine existing decks to study together.',
      action: 'Open Flashcards', to: '/cards', detail: data?.decks === undefined ? undefined : data.decks ? plural(data.decks, 'saved deck') : 'Ready for your first deck' },
    { title: 'Play a matching game', description: 'Choose a flashcard deck and pair its prompts with answers.',
      action: 'Open Matching', to: '/review/matching' },
    { title: 'Recall or sort', description: 'Type an answer before revealing it, or sort your own examples into groups.',
      action: 'More study games', to: '/review/games' },
    { title: 'Practice on your own', description: 'Try questions without your notes and go back to what you missed.',
      action: 'Open Practice', to: '/practice', detail: data?.sets === undefined ? undefined : data.sets ? plural(data.sets, 'saved practice set') : 'Ready for your first practice set' },
    ...(showsExamTools(level) ? [{ title: 'Prepare for an exam', description: 'Find practice gaps or try a timed mock exam.',
      action: 'Open Exam Hall', to: '/exams' }] : []),
    { title: 'See how studying is going', description: 'Look back at your study time and practice history.',
      action: 'View progress', to: '/progress' },
  ] : [
    { title: 'Make it yours', description: 'Change your appearance, school setup, or other preferences.',
      action: 'Open Settings', to: '/settings' },
    ...(allowsAccounts(level) ? [{ title: 'Link school services', description: 'Manage optional Google Classroom and Calendar connections.',
      action: 'Manage connections', to: '/settings/account?go=school-connections' }] : []),
    { title: 'Keep a backup', description: 'Save a copy of your work, or restore an existing backup.',
      action: 'Open backups', to: '/settings/account?go=backup',
      detail: data?.lastBackup === undefined ? undefined : data.lastBackup === null || !Number.isFinite(data.lastBackup) ? 'No backup date saved on this device' : 'Last backup: ' + backupDate.format(data.lastBackup) },
    { title: 'Recover removed work', description: 'Find and restore recently deleted items.',
      action: 'Open Trash', to: '/trash' },
    { title: 'Set up offline study', description: 'Install Study Forge or prepare a study pack for this device.',
      action: 'Open install and offline', to: '/settings/install' },
    { title: 'Get the hang of things', description: 'Practice with Academy lessons without changing your own work.',
      action: 'Open Academy', to: '/help' },
  ];

  return (
    <div className="page workspace-home" data-testid={'workspace-home-' + workspace}>
      <header className="workspace-home-header workspace-page-head">
        <div>
          <span className="workspace-eyebrow">Workspace home</span>
          <h1>{title[workspace]}</h1>
          <p className="muted">{intro[workspace]}</p>
        </div>
      </header>
      <ul className="workspace-home-grid" role="list">
        {shortcuts.map(shortcut => <li className="workspace-home-card" key={shortcut.to}>
          <h2>{shortcut.title}</h2>
          <p className="muted">{shortcut.description}</p>
          {shortcut.detail && <p className="workspace-home-detail">{shortcut.detail}</p>}
          <div className="workspace-home-actions"><Link className="button" to={shortcut.to}>{shortcut.action}</Link></div>
        </li>)}
      </ul>
    </div>
  );
}
