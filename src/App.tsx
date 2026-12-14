import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { dateFormatVersion, subscribeDateFormat } from './data/dateFormat';
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AccountMenu } from './components/AccountMenu';
import { PrimaryWorkspaceNavigation, SecondaryWorkspaceNavigation } from './components/WorkspaceNavigation';
import { PageTip } from './components/PageTip';
import { WalkthroughProvider } from './features/walkthrough/Walkthrough';
import { CalculatorProvider } from './components/calculator/CalculatorWindow';
import { TermsPage } from './features/TermsPage';
import { AgreementPage } from './features/AgreementPage';
import { agreedNow, subscribeAgreement } from './data/agreement';
import { RecorderProvider, RecordingBar } from './components/Recorder';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PageScroll } from './components/PageScroll';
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
import { getActiveAccount } from './data/account';
import { START_PATHS, useDisplayPrefs } from './data/displayPrefs';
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
const CombineStudySetsPage = lazy(() => import('./features/CombineStudySetsPage').then(module => ({ default: module.CombineStudySetsPage })));
const WorkspaceHomePage = lazy(() => import('./features/WorkspaceHomePage').then(module => ({ default: module.WorkspaceHomePage })));
const ReviewGamesPage = lazy(() => import('./features/ReviewGamesPage'));
const TopicNotesPage = lazy(() => import('./features/TopicNotesPage'));
const LearnModePage = lazy(() => import('./features/LearnModePage'));
const MatchDeckPickerPage = lazy(() => import('./features/MatchDeckPickerPage'));
const MultiStudyPage = lazy(() => import('./features/MultiStudyPage').then(module => ({ default: module.MultiStudyPage })));
const StudyImportPage = lazy(() => import('./features/StudyImportPage').then((module) => ({ default: module.StudyImportPage })));
const FocusTimerPage = lazy(() => import('./features/FocusTimerPage').then((module) => ({ default: module.FocusTimerPage })));
const StudyReferencePage = lazy(() => import('./features/StudyReferencePage').then((module) => ({ default: module.StudyReferencePage })));
const CampusPage = lazy(() => import('./features/CampusPage').then((module) => ({ default: module.CampusPage })));
const CalendarSyncPage = lazy(() => import('./features/CalendarSyncPage').then((module) => ({ default: module.CalendarSyncPage })));
const StudyPlanPage = lazy(() => import('./features/StudyPlanPage').then((module) => ({ default: module.StudyPlanPage })));
const GpaCalculatorPage = lazy(() => import('./features/GpaCalculatorPage').then((module) => ({ default: module.GpaCalculatorPage })));

// Less frequent tools load on their own route. The built service worker still caches the chunks offline.
const AcademyHome = lazy(() => import('./features/academy/AcademyHome').then(module => ({ default: module.AcademyHome })));
const SemesterPage = lazy(() => import('./features/SemesterPage').then(module => ({ default: module.SemesterPage })));
const SchoolYearsPage = lazy(() => import('./features/SchoolYearsPage').then(module => ({ default: module.SchoolYearsPage })));
const TimetablePage = lazy(() => import('./features/TimetablePage').then(module => ({ default: module.TimetablePage })));
const TestPrepPage = lazy(() => import('./features/TestPrepPage').then(module => ({ default: module.TestPrepPage })));
const ClassroomPage = lazy(() => import('./features/ClassroomPage').then(module => ({ default: module.ClassroomPage })));
const CitationPage = lazy(() => import('./features/CitationPage').then(module => ({ default: module.CitationPage })));
const CramPage = lazy(() => import('./features/CramPage').then(module => ({ default: module.CramPage })));
const ExamStartPage = lazy(() => import('./features/ExamStartPage').then(module => ({ default: module.ExamStartPage })));
const ExamRunPage = lazy(() => import('./features/ExamRunPage').then(module => ({ default: module.ExamRunPage })));
const GoogleCalendarPage = lazy(() => import('./features/GoogleCalendarPage').then(module => ({ default: module.GoogleCalendarPage })));
const ScheduleLinksPage = lazy(() => import('./features/ScheduleLinksPage').then(module => ({ default: module.ScheduleLinksPage })));
const SchedulePage = lazy(() => import('./features/SchedulePage').then(module => ({ default: module.SchedulePage })));
const AcademyLesson = lazy(() => import('./features/academy/LessonPage').then(module => ({ default: module.LessonPage })));

function NotFound() {
  return (
    <div className="page page-missing">
      <h1>This page doesn't exist</h1>
      <p className="muted">The link may be old, or what it opened may have been deleted.</p>
      <NavLink className="button primary" to="/">Go to Today</NavLink>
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
  useEffect(() => {
    const show = () => setUpdateBlocked(true);
    window.addEventListener('study-forge-update-blocked', show);
    return () => window.removeEventListener('study-forge-update-blocked', show);
  }, []);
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
      <AuthShell backTo="/welcome">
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
        <PrimaryWorkspaceNavigation />
        <div className="workspace">
        <AccountMenu />
        <OfflineNotices />
        <CalendarOffer />
        <DueReminders />
        <main id="content" tabIndex={-1}>
          <PageScroll />
          {updateBlocked && <p className="notice" role="alert">Study Forge was updated. Close its other tabs, then reload this one. Your files are safe.</p>}
          <RecordingBar />
          <SecondaryWorkspaceNavigation />
          <PageTip />
          {/* Each screen fails alone. key resets the boundary after moving to another screen. */}
          <ErrorBoundary key={pathname}>
            <Suspense fallback={<p className="page muted">Loading…</p>}>
              <Routes>
                <Route path="/" element={<TodayPage />} />
                <Route path="/learn" element={<WorkspaceHomePage key="learn" workspace="learn" />} />
                <Route path="/review" element={<WorkspaceHomePage key="review" workspace="review" />} />
                <Route path="/review/games" element={<ReviewGamesPage />} />
                <Route path="/review/matching" element={<MatchDeckPickerPage />} />
                <Route path="/manage" element={<Navigate to="/settings" replace />} />
                <Route path="/courses" element={<CoursesPage />} />
                <Route path="/courses/new-semester" element={<SemesterPage />} />
                <Route path="/courses/gpa" element={<GpaCalculatorPage />} />
                <Route path="/courses/years" element={<SchoolYearsPage />} />
                <Route path="/courses/schedule" element={<Navigate to="/calendar/my-schedule" replace />} />
                <Route path="/test-prep" element={<TestPrepPage />} />
                <Route path="/classroom" element={<ClassroomPage />} />
                <Route path="/courses/:id" element={<CourseDetailPage />} />
                <Route path="/library" element={<LibraryPage />} />
                <Route path="/import-from-files" element={<PhoneImportPage />} />
                <Route path="/files/:id" element={<ViewerPage />} />
                <Route path="/calendar" element={<CalendarPage />} />
                <Route path="/calendar/campus" element={<CampusPage />} />
                <Route path="/calendar/sync" element={<CalendarSyncPage />} />
                <Route path="/calendar/study-plan" element={<StudyPlanPage />} />
                <Route path="/calendar/print-study-plan" element={<Navigate to="/calendar/study-plan" replace />} />
                <Route path="/calendar/schedule" element={<Navigate to="/schedule/add" replace />} />
                <Route path="/schedule" element={<Navigate to="/calendar/my-schedule" replace />} />
                <Route path="/schedule/add" element={<SchedulePage />} />
                <Route path="/schedule/links" element={<ScheduleLinksPage />} />
                <Route path="/schedule/saved-timetable" element={<TimetablePage legacy />} />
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
                <Route path="/cards/combine" element={<CombineStudySetsPage key="cards" kind="cards" />} />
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
                <Route path="/practice/combine" element={<CombineStudySetsPage key="practice" kind="practice" />} />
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
                <Route path="/study/learn" element={<LearnModePage />} />
                <Route path="/study/import" element={<StudyImportPage key="lesson" mode="lesson" />} />
                <Route path="/study" element={<StudyPage />} />
                <Route path="/study/lessons/:id" element={<LessonPage />} />
                <Route path="/study/lessons/:lessonId/checkpoints/:id/edit" element={<CheckpointEditorPage />} />
                <Route path="/study/checkpoints/:id" element={<SessionPage />} />
                <Route path="/study/checkpoints/:checkpointId/review" element={<CheckpointReviewPage />} />
                <Route path="/notes" element={<NotesPage />} />
                <Route path="/notes/citations" element={<CitationPage />} />
                <Route path="/notes/draft-review" element={<Navigate to="/planner/rubric-review" replace />} />
                <Route path="/notes/:id/writing-tools" element={<WritingToolsPage />} />
                <Route path="/notes/combine" element={<CombineStudySetsPage key="notes" kind="notes" />} />
                <Route path="/notes/topic" element={<TopicNotesPage />} />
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
