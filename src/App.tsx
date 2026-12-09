import { Fragment, lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { dateFormatVersion, subscribeDateFormat } from './data/dateFormat';
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AccountMenu } from './components/AccountMenu';
import { NAV_ICONS } from './components/NavIcons';
import { WalkthroughProvider } from './features/walkthrough/Walkthrough';
import { CalculatorProvider } from './components/calculator/CalculatorWindow';
import { TermsPage } from './features/TermsPage';
import { AgreementPage } from './features/AgreementPage';
import { agreedNow, subscribeAgreement } from './data/agreement';
import { RecorderProvider, RecordingBar } from './components/Recorder';
import { ErrorBoundary } from './components/ErrorBoundary';
import { CalendarOffer } from './components/CalendarOffer';
import { OfflineNotices } from './components/OfflineNotices';
import { SaveProvider, SavePanel } from './components/SaveQueue';
import { UndoBar } from './components/UndoBar';
import { TodoPanel } from './components/TodoPanel';
import { DueReminders } from './components/DueReminders';
import { CourseDetailPage } from './features/CourseDetailPage';
import { CoursesPage } from './features/CoursesPage';
import { LibraryPage } from './features/LibraryPage';
import { PhoneImportPage } from './features/PhoneImportPage';
import { NoteEditorPage } from './features/NoteEditorPage';
import { NotesPage } from './features/NotesPage';
import { CheckpointEditorPage } from './features/guided/CheckpointEditorPage';
import { LessonPage } from './features/guided/LessonPage';
import { SessionPage } from './features/guided/SessionPage';
import { CheckpointReviewPage } from './features/guided/CheckpointReviewPage';
import { StudyPage } from './features/guided/StudyPage';
import { RecordPage } from './features/RecordPage';
import { AuthShell, AuthTabsPage, ForgotEmailPage, ForgotPasswordPage, PrivacyPage } from './features/AuthPages';
import { HomePage } from './features/HomePage';
import { isNewVisitor, WELCOME_SEEN_EVENT } from './data/firstVisit';
import { useSchoolWords } from './data/schoolLevel';
import { getActiveAccount } from './data/account';
import { setDisplayPref, START_PATHS, useDisplayPrefs } from './data/displayPrefs';
import './features/SimpleMode.css';

/** Every way into an account. These render on their own page, outside the dashboard. */
const AUTH_ROUTES = ['/auth', '/login', '/signup', '/sign-in', '/sign-up', '/forgot-password', '/forgot-email', '/account-recovery'];
import { SearchPage } from './features/SearchPage';
import { ExamHallPage } from './features/ExamHallPage';
import { ExamResultPage } from './features/ExamResultPage';
import { DeckPage } from './features/DeckPage';
import { MatchCardsPage } from './features/MatchCardsPage';
import { FlashcardsPage } from './features/FlashcardsPage';
import { ReviewPage } from './features/ReviewPage';
import { PracticePage } from './features/PracticePage';
import { PracticeSessionPage } from './features/PracticeSessionPage';
import { PracticeSetPage } from './features/PracticeSetPage';
import { PlannerItemPage } from './features/PlannerItemPage';
import { RubricDraftReviewPage } from './features/RubricDraftReviewPage';
import { PlannerPage } from './features/PlannerPage';
import { CalendarEventPage } from './features/CalendarEventPage';
import { CalendarPage } from './features/CalendarPage';
import { ProgressPage } from './features/ProgressPage';
import { TrashPage } from './features/TrashPage';
import { chooseStartingRetention } from './data/trashPolicy';
import { sweepTrashWhenIdle } from './data/trashRows';
import { SettingsPage } from './features/SettingsPage';
import { TodayPage } from './features/TodayPage';

// The viewer loads the PDF reader, so it only downloads when a file is opened.
const ViewerPage = lazy(() => import('./features/ViewerPage'));
const WritingToolsPage = lazy(() => import('./features/WritingToolsPage').then((module) => ({ default: module.WritingToolsPage })));
const MultiStudyPage = lazy(() => import('./features/MultiStudyPage').then(module => ({ default: module.MultiStudyPage })));
const StudyImportPage = lazy(() => import('./features/StudyImportPage').then((module) => ({ default: module.StudyImportPage })));
const FocusTimerPage = lazy(() => import('./features/FocusTimerPage').then((module) => ({ default: module.FocusTimerPage })));
const StudyReferencePage = lazy(() => import('./features/StudyReferencePage').then((module) => ({ default: module.StudyReferencePage })));
const PrintStudyPlanPage = lazy(() => import('./features/PrintStudyPlanPage').then((module) => ({ default: module.PrintStudyPlanPage })));
const GpaCalculatorPage = lazy(() => import('./features/GpaCalculatorPage').then((module) => ({ default: module.GpaCalculatorPage })));

// Less frequent tools load on their own route. The built service worker still caches the chunks offline.
const AcademyHome = lazy(() => import('./features/academy/AcademyHome').then(module => ({ default: module.AcademyHome })));
const SemesterPage = lazy(() => import('./features/SemesterPage').then(module => ({ default: module.SemesterPage })));
const SchoolYearsPage = lazy(() => import('./features/SchoolYearsPage').then(module => ({ default: module.SchoolYearsPage })));
const TimetablePage = lazy(() => import('./features/TimetablePage').then(module => ({ default: module.TimetablePage })));
const TestPrepPage = lazy(() => import('./features/TestPrepPage').then(module => ({ default: module.TestPrepPage })));
const ImportReviewPage = lazy(() => import('./features/ImportReviewPage').then(module => ({ default: module.ImportReviewPage })));
const ClassroomPage = lazy(() => import('./features/ClassroomPage').then(module => ({ default: module.ClassroomPage })));
const CitationPage = lazy(() => import('./features/CitationPage').then(module => ({ default: module.CitationPage })));
const DraftReviewPage = lazy(() => import('./features/DraftReviewPage').then(module => ({ default: module.DraftReviewPage })));
const CramPage = lazy(() => import('./features/CramPage').then(module => ({ default: module.CramPage })));
const ExamStartPage = lazy(() => import('./features/ExamStartPage').then(module => ({ default: module.ExamStartPage })));
const ExamRunPage = lazy(() => import('./features/ExamRunPage').then(module => ({ default: module.ExamRunPage })));
const GoogleCalendarPage = lazy(() => import('./features/GoogleCalendarPage').then(module => ({ default: module.GoogleCalendarPage })));
const SchedulePage = lazy(() => import('./features/SchedulePage').then(module => ({ default: module.SchedulePage })));
const AcademyLesson = lazy(() => import('./features/academy/LessonPage').then(module => ({ default: module.LessonPage })));

/* Grouped so the sidebar reads in three short blocks instead of one long list. The group names
 * show in the desktop sidebar and in the phone’s More panel. */
const MAIN_LINKS = [
  { to: '/', label: 'Today', end: true, group: 'Plan' },
  { to: '/courses', label: 'Courses', end: false, group: 'Plan' },
  { to: '/library', label: 'Library', end: false, group: 'Plan' },
  { to: '/planner', label: 'Planner', end: false, group: 'Plan' },
  { to: '/calendar', label: 'Calendar', end: false, group: 'Plan' },
  { to: '/study', label: 'Study', end: false, group: 'Learn and capture' },
  { to: '/notes', label: 'Notes', end: false, group: 'Learn and capture' },
  { to: '/record', label: 'Record', end: false, group: 'Learn and capture' },
  { to: '/cards', label: 'Flashcards', end: false, group: 'Review' },
  { to: '/progress', label: 'Progress', end: false, group: 'Review' },
];

/** The sections that stay on a phone's bottom bar. Everything else is one tap away under More. */
const PHONE_BAR = ['/', '/courses', '/planner', '/cards'];

const MORE_ICON = (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <circle cx="5" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="19" cy="12" r="1.3" />
  </svg>
);

function NotFound() {
  return (
    <div className="page">
      <h1>This page doesn't exist</h1>
      <NavLink to="/">Go to Today</NavLink>
    </div>
  );
}

export function App() {
  const { pathname } = useLocation();
  // A new date or time format redraws every screen at once.
  useSyncExternalStore(subscribeDateFormat, dateFormatVersion);
  // Undecided until the device has been looked at. Only someone with no account and no work of
  // their own is met by the welcome page instead of their own dashboard.
  const [newVisitor, setNewVisitor] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    isNewVisitor(Boolean(getActiveAccount())).then((answer) => {
      if (!active) return;
      setNewVisitor(answer);
      /*
       * Trash cleanup, decided and then run once the device has been looked at.
       *
       * A brand-new student starts on the recommended 30 days; anyone who already has work keeps
       * deleting things themselves until they choose otherwise, so this update never empties a
       * Trash that was filled under the old promise. The sweep then deletes whatever has passed
       * its date — on opening, because there is no server to do it while Study Forge is closed, and
       * once the browser is idle, because nothing a student is waiting for depends on it.
       */
      chooseStartingRetention(!answer);
      sweepTrashWhenIdle();
    });
    const started = () => setNewVisitor(false);
    window.addEventListener(WELCOME_SEEN_EVENT, started);
    return () => { active = false; window.removeEventListener(WELCOME_SEEN_EVENT, started); };
  }, []);
  const agreed = useSyncExternalStore(subscribeAgreement, agreedNow);
  const words = useSchoolWords();
  const { workspaceView, startPage } = useDisplayPrefs();
  const simpleMode = workspaceView === 'simple';
  const navigate = useNavigate();
  // A bare launch can honor the default destination; explicit Today and any deep link stay put.
  const launchAtRoot = useRef(window.location.hash === '' && pathname === '/');
  useEffect(() => {
    if (!launchAtRoot.current || newVisitor === null) return;
    launchAtRoot.current = false;
    if (agreed && !newVisitor && pathname === '/' && window.location.hash === '' && startPage !== 'today') {
      navigate(START_PATHS[startPage], { replace: true });
    }
  }, [agreed, navigate, newVisitor, pathname, startPage]);
  const [updateBlocked, setUpdateBlocked] = useState(false);
  // The phone's More sheet: closes on moving to another screen, on Escape, and on a tap outside it.
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  useEffect(() => setMoreOpen(false), [pathname]);
  useEffect(() => setMoreOpen(false), [simpleMode]);
  useEffect(() => {
    if (!moreOpen) return;
    const away = (event: PointerEvent) => { if (!moreRef.current?.contains(event.target as Node)) setMoreOpen(false); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMoreOpen(false);
      moreButton.current?.focus();
    };
    const panel = moreRef.current?.querySelector('#nav-more-sheet');
    const first = panel?.querySelector<HTMLAnchorElement>('a[aria-current="page"]') ?? panel?.querySelector<HTMLAnchorElement>('a');
    first?.focus({ preventScroll: true });
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', escape); };
  }, [moreOpen]);
  useEffect(() => {
    const show = () => setUpdateBlocked(true);
    window.addEventListener('study-forge-update-blocked', show);
    return () => window.removeEventListener('study-forge-update-blocked', show);
  }, []);
  // Flashcards is the review entry point; highlight it for its sibling modes too.
  const onReview = ['/cards', '/practice', '/exams'].some((path) => pathname === path || pathname.startsWith(`${path}/`));
  const shownLinks = MAIN_LINKS;
  const extraLinks = shownLinks.filter((link) => !PHONE_BAR.includes(link.to));
  const groups = [...new Set(shownLinks.map(link => link.group))];
  const goFromMore = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    setMoreOpen(false);
    requestAnimationFrame(() => document.getElementById('content')?.focus({ preventScroll: true }));
  };
  const labelOf = (link: typeof MAIN_LINKS[number]) => (link.to === '/courses' ? words.Courses : link.label);
  const moreActive = pathname === '/trash' || extraLinks.some((link) => pathname === link.to || pathname.startsWith(`${link.to}/`));
  // The way in is its own page. It never borrows the student dashboard's shell: no main navigation,
  // no account bar, no recording bar, no floating controls.
  if (pathname === '/welcome') return <HomePage />;
  // A new visitor meets the welcome page first; everyone else goes straight to their own work.
  if (pathname === '/' && newVisitor === null) return <p className="page muted">Loading…</p>;
  if (pathname === '/' && newVisitor) return <HomePage />;

  // Nobody uses Study Forge, signed in or not, until they've opened and agreed to the Terms of Use
  // and the Privacy Policy. Both documents can still be read on their own.
  if (!agreed) {
    return (
      <AuthShell>
        {pathname === '/terms' ? <TermsPage /> : pathname === '/privacy' ? <PrivacyPage /> : <AgreementPage />}
      </AuthShell>
    );
  }

  if (AUTH_ROUTES.includes(pathname)) {
    return (
      <AuthShell>
        <ErrorBoundary key={pathname}>
          <Suspense fallback={<p className="muted">Loading…</p>}>
            <Routes>
              <Route path="/auth" element={<AuthTabsPage mode="sign-in" />} />
              <Route path="/login" element={<AuthTabsPage mode="sign-in" />} />
              <Route path="/signup" element={<AuthTabsPage mode="sign-up" />} />
              {/* The older addresses still work, so saved links and bookmarks don't break. */}
              <Route path="/sign-in" element={<AuthTabsPage mode="sign-in" />} />
              <Route path="/sign-up" element={<AuthTabsPage mode="sign-up" />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/forgot-email" element={<ForgotEmailPage />} />
              <Route path="/account-recovery" element={<ForgotEmailPage />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </AuthShell>
    );
  }

  return (
    <SaveProvider>
    <RecorderProvider>
    <WalkthroughProvider>
    <CalculatorProvider>
      <div className="shell" data-simple-mode={simpleMode || undefined}>
        <a className="skip" href="#content" onClick={(event) => {
          event.preventDefault();
          document.getElementById('content')?.focus();
        }}>Skip to content</a>
        <nav className="nav" aria-label="Main">
          <NavLink to="/" className="brand" aria-label="Study Forge, go to Today">
            <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
            Study Forge
          </NavLink>
          <div className="nav-links">
            {shownLinks.map((link, index) => (
              <Fragment key={link.to}>
                {(index === 0 || shownLinks[index - 1].group !== link.group) && <span className="nav-group" aria-hidden="true">{link.group}</span>}
                <NavLink to={link.to} end={link.end} aria-label={link.to === '/cards' ? labelOf(link) : undefined} title={link.to === '/cards' ? 'Flashcards and review tools' : undefined}
                  className={({ isActive }) => [isActive || (link.to === '/cards' && onReview) ? 'active' : '', PHONE_BAR.includes(link.to) ? '' : 'nav-extra'].filter(Boolean).join(' ') || undefined}>
                  {NAV_ICONS[link.to]}<span className={link.to === '/cards' ? 'nav-long-label' : undefined}>{labelOf(link)}</span>
                  {link.to === '/cards' && <span className="nav-short-label" aria-hidden="true">Cards</span>}
                </NavLink>
              </Fragment>
            ))}
            <div className="nav-more" ref={moreRef}>
              <button type="button" ref={moreButton} className={moreActive ? 'nav-more-button active' : 'nav-more-button'} aria-expanded={moreOpen} aria-controls={moreOpen ? 'nav-more-sheet' : undefined} onClick={() => setMoreOpen(!moreOpen)}>
                {MORE_ICON}<span>More</span>
              </button>
              {moreOpen && (
                <div className="nav-more-sheet" id="nav-more-sheet" data-testid="nav-more-sheet">
                  <div className="nav-sheet-title">More in Study Forge</div>
                  {groups.map(group => {
                    const links = extraLinks.filter(link => link.group === group);
                    return links.length ? <div className="nav-sheet-group" key={group} role="group" aria-label={group}>
                      <span aria-hidden="true">{group}</span>
                      <div>{links.map(link => <NavLink key={link.to} to={link.to} end={link.end} onClick={goFromMore}>
                        {NAV_ICONS[link.to]}<span>{labelOf(link)}</span>
                      </NavLink>)}</div>
                    </div> : null;
                  })}
                  <div className="nav-sheet-group" role="group" aria-label="Manage">
                    <span aria-hidden="true">Manage</span>
                    <div><NavLink to="/trash" onClick={goFromMore}>{NAV_ICONS['/trash']}<span>Trash</span></NavLink></div>
                  </div>
                  {simpleMode && <button type="button" className="button quiet simple-menu-full" onClick={() => {
                    setDisplayPref('workspaceView', 'full');
                    requestAnimationFrame(() => document.getElementById('content')?.focus({ preventScroll: true }));
                  }}>Switch to Full view</button>}
                </div>
              )}
            </div>
          </div>
          {/* Trash is its own place, apart from the sections. On a phone the same destination lives under More. */}
          <NavLink to="/trash" className="nav-trash" data-testid="nav-trash">{NAV_ICONS['/trash']}<span>Trash</span></NavLink>
        </nav>
        <div className="workspace">
        <AccountMenu />
        <OfflineNotices />
        <CalendarOffer />
        <DueReminders />
        <main id="content" tabIndex={-1}>
          {updateBlocked && <p className="notice" role="alert">Study Forge was updated. Close its other tabs, then reload this one. Your files are safe.</p>}
          <RecordingBar />
          {/* Each screen fails alone. key resets the boundary after moving to another screen. */}
          <ErrorBoundary key={pathname}>
            <Suspense fallback={<p className="page muted">Loading…</p>}>
              <Routes>
                <Route path="/" element={<TodayPage />} />
                <Route path="/courses" element={<CoursesPage />} />
                <Route path="/courses/new-semester" element={<SemesterPage />} />
                <Route path="/courses/gpa" element={<GpaCalculatorPage />} />
                <Route path="/courses/years" element={<SchoolYearsPage />} />
                <Route path="/courses/schedule" element={<Navigate to="/calendar/my-schedule" replace />} />
                <Route path="/test-prep" element={<TestPrepPage />} />
                <Route path="/courses/review" element={<ImportReviewPage />} />
                <Route path="/classroom" element={<ClassroomPage />} />
                <Route path="/courses/:id" element={<CourseDetailPage />} />
                <Route path="/library" element={<LibraryPage />} />
                <Route path="/import-from-files" element={<PhoneImportPage />} />
                <Route path="/files/:id" element={<ViewerPage />} />
                <Route path="/calendar" element={<CalendarPage />} />
                <Route path="/calendar/print-study-plan" element={<PrintStudyPlanPage />} />
                <Route path="/calendar/schedule" element={<SchedulePage />} />
                <Route path="/calendar/my-schedule" element={<TimetablePage />} />
                <Route path="/calendar/google" element={<GoogleCalendarPage />} />
                <Route path="/calendar/event/:id" element={<CalendarEventPage />} />
                <Route path="/progress" element={<ProgressPage />} />
                <Route path="/trash" element={<TrashPage />} />
                <Route path="/bin" element={<Navigate to="/trash" replace />} />
                <Route path="/planner" element={<PlannerPage />} />
                <Route path="/planner/rubric-review" element={<RubricDraftReviewPage />} />
                <Route path="/planner/:id" element={<PlannerItemPage />} />
                <Route path="/cards/import" element={<StudyImportPage key="cards" mode="cards" />} />
                <Route path="/cards" element={<FlashcardsPage />} />
                <Route path="/cards/review" element={<ReviewPage />} />
                <Route path="/cards/:id" element={<DeckPage />} />
                <Route path="/cards/:id/match" element={<MatchCardsPage />} />
                <Route path="/privacy" element={<PrivacyPage />} />
                <Route path="/terms" element={<TermsPage />} />
                <Route path="/help" element={<AcademyHome />} />
                <Route path="/academy" element={<AcademyHome />} />
                <Route path="/help/lessons/:id" element={<AcademyLesson />} />
                <Route path="/help/guide" element={<Navigate to="/help" replace />} />
                <Route path="/practice" element={<PracticePage />} />
                <Route path="/practice/session" element={<PracticeSessionPage />} />
                <Route path="/practice/:id" element={<PracticeSetPage />} />
                <Route path="/search" element={<SearchPage />} />
                <Route path="/exams/import" element={<StudyImportPage key="exam" mode="exam" />} />
                <Route path="/exams" element={<ExamHallPage />} />
                <Route path="/exams/start" element={<ExamStartPage />} />
                <Route path="/exams/run" element={<ExamRunPage />} />
                <Route path="/exams/result/:id" element={<ExamResultPage />} />
                <Route path="/exams/cram" element={<CramPage />} />
                <Route path="/study/reference" element={<StudyReferencePage />} />
                <Route path="/study/focus" element={<FocusTimerPage />} />
                <Route path="/study/create" element={<MultiStudyPage />} />
                <Route path="/study/import" element={<StudyImportPage key="lesson" mode="lesson" />} />
                <Route path="/study" element={<StudyPage />} />
                <Route path="/study/lessons/:id" element={<LessonPage />} />
                <Route path="/study/lessons/:lessonId/checkpoints/:id/edit" element={<CheckpointEditorPage />} />
                <Route path="/study/checkpoints/:id" element={<SessionPage />} />
                <Route path="/study/checkpoints/:checkpointId/review" element={<CheckpointReviewPage />} />
                <Route path="/notes" element={<NotesPage />} />
                <Route path="/notes/citations" element={<CitationPage />} />
                <Route path="/notes/draft-review" element={<DraftReviewPage />} />
                <Route path="/notes/:id/writing-tools" element={<WritingToolsPage />} />
                <Route path="/notes/:id" element={<NoteEditorPage />} />
                <Route path="/record" element={<RecordPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/settings/:category" element={<SettingsPage />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </ErrorBoundary>
        </main>
        </div>
        <TodoPanel />
        <UndoBar />
        <SavePanel />
      </div>
    </CalculatorProvider>
    </WalkthroughProvider>
    </RecorderProvider>
    </SaveProvider>
  );
}
