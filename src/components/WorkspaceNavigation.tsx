import { Link, useLocation } from 'react-router-dom';
import { allowsAccounts, useSchool, useSchoolWords } from '../data/schoolLevel';
import { NAV_ICONS } from './NavIcons';
import { ReviewViewLinks, WorkspaceViewLinks } from './WorkspaceViewLinks';
import './WorkspaceNavigation.css';

type Area = 'plan' | 'learn' | 'review' | 'manage';
// Manage has no home of its own: its tools are all in the bar above, so it opens Settings.
const areas = [
  { key: 'plan', label: 'Plan', to: '/', icon: '/planner' },
  { key: 'learn', label: 'Learn & Capture', to: '/learn', icon: '/study' },
  { key: 'review', label: 'Review', to: '/review', icon: '/cards' },
  { key: 'manage', label: 'Manage', to: '/settings', icon: '/settings' },
] as const;

const isUnder = (pathname: string, route: string) => pathname === route || pathname.startsWith(`${route}/`);
/*
 * Making study materials is shared by Learn & Capture and Review. Opened from Review, it stays in
 * Review instead of quietly switching the student to another workspace.
 */
let lastArea: Area | undefined;
function areaFor(pathname: string): Area | undefined {
  const area = baseAreaFor(pathname);
  if (isUnder(pathname, '/study/create') && lastArea === 'review') return 'review';
  lastArea = area;
  return area;
}
function baseAreaFor(pathname: string): Area | undefined {
  if (pathname === '/' || ['/courses', '/classroom', '/library', '/files', '/import-from-files', '/planner', '/calendar', '/schedule'].some(route => isUnder(pathname, route))) return 'plan';
  if (pathname === '/learn' || ['/study', '/notes', '/record'].some(route => isUnder(pathname, route))) return 'learn';
  if (isUnder(pathname, '/review') || ['/cards', '/practice', '/exams', '/test-prep', '/progress'].some(route => isUnder(pathname, route))) return 'review';
  if (['/settings', '/trash', '/bin', '/help', '/academy', '/privacy', '/terms'].some(route => isUnder(pathname, route))) return 'manage';
  return undefined;
}

export function PrimaryWorkspaceNavigation() {
  const { pathname } = useLocation();
  const active = areaFor(pathname);
  return (
    <nav className="nav workspace-primary" aria-label="Main">
      <Link to="/" className="brand" aria-label="Study Forge, go to Today">
        <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
        Study Forge
      </Link>
      <div className="nav-links" data-testid="workspace-primary">
        {areas.map(area => (
          <Link key={area.key} to={area.to} aria-current={active === area.key ? 'location' : undefined}
            className={active === area.key ? 'active' : undefined}>
            {NAV_ICONS[area.icon]}<span>{area.label}</span>
          </Link>
        ))}
      </div>
    </nav>
  );
}

export function SecondaryWorkspaceNavigation() {
  const { pathname, search } = useLocation();
  const words = useSchoolWords();
  const canConnect = allowsAccounts(useSchool().level);
  const query = new URLSearchParams(search);
  const active = areaFor(pathname);
  if (!active) return null;
  if (active === 'review') {
    // The three landing pages render their own Review links to preserve the selected course.
    if (['/cards', '/practice', '/exams'].includes(pathname)) return null;
    const tab = pathname === '/review' ? 'home' : (isUnder(pathname, '/review/games') || isUnder(pathname, '/review/matching')) ? 'games' : isUnder(pathname, '/exams') ? 'exams' : (isUnder(pathname, '/practice') || pathname === '/test-prep') ? 'practice' : isUnder(pathname, '/progress') ? 'progress' : 'cards';
    return <div className="workspace-secondary"><ReviewViewLinks active={tab} courseId={query.get('course') ?? ''} showCreate={false} /></div>;
  }
  if (active === 'plan') {
    const paths = [
      { key: '/', label: 'Today', to: '/' },
      { key: '/courses', label: words.Courses, to: '/courses' },
      { key: '/planner', label: 'Planner', to: '/planner' },
      { key: '/calendar', label: 'Calendar', to: '/calendar' },
      { key: '/library', label: 'Library', to: '/library' },
    ];
    const tab = paths.find(item => isUnder(pathname, item.key))?.key
      ?? (isUnder(pathname, '/schedule') ? '/calendar' : pathname === '/classroom' ? '/courses' : '/library');
    // On narrow file readers the breadcrumb already provides a way back to Library.
    // Reserve the space above the document for its own controls and content.
    return <div className={isUnder(pathname, '/files') ? 'workspace-secondary workspace-secondary-file' : 'workspace-secondary'}><WorkspaceViewLinks label="Plan tools" active={tab} links={paths} /></div>;
  }
  if (active === 'learn') {
    const tab = pathname === '/learn' ? 'home' : isUnder(pathname, '/study/create') ? 'materials' : isUnder(pathname, '/notes') ? 'notes' : isUnder(pathname, '/record') ? 'record' : 'study';
    return <div className="workspace-secondary"><WorkspaceViewLinks label="Learn & Capture tools" active={tab} links={[
      { key: 'study', label: 'Study', to: '/study' },
      { key: 'notes', label: 'Notes', to: '/notes' },
      { key: 'record', label: 'Record', to: '/record' },
      { key: 'materials', label: 'Study materials', to: '/study/create' },
    ]} /></div>;
  }
  const tab = ['/trash', '/bin'].includes(pathname) ? 'trash'
    : ['/help', '/academy'].some(route => isUnder(pathname, route)) ? 'help'
    : pathname === '/settings/account' && query.get('go') === 'backup' ? 'backups'
    // Only the Connections link itself lights Connections; the Account settings page is Settings.
    : pathname === '/settings/account' && query.get('go') === 'school-connections' ? 'connections' : 'settings';
  return <div className="workspace-secondary">
    <WorkspaceViewLinks label="Manage tools" active={tab} links={[
      { key: 'settings', label: 'Settings', to: '/settings' },
      ...(canConnect ? [{ key: 'connections', label: 'Connections', to: '/settings/account?go=school-connections' }] : []),
      { key: 'backups', label: 'Backups', to: '/settings/account?go=backup' },
      { key: 'trash', label: 'Trash', to: '/trash', testId: 'nav-trash' },
      { key: 'help', label: 'Academy', to: '/help' },
    ]} />
  </div>;
}
