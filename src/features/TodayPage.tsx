import './TodayRefresh.css';
import { scopedPath } from '../data/courseScope';
import { listFocusSessions } from '../data/focusTimer';
import { formatWhen } from '../data/dateFormat';
import { useEffect, useState } from 'react';
import { DailyGreeting } from './DailyGreeting';
import { DailyHomePlan } from './DailyHomePlan';
import { RecentActivity } from '../components/RecentActivity';
import { useWalkthrough } from './walkthrough/Walkthrough';
import { Link } from 'react-router-dom';
import { MaterialList } from '../components/MaterialList';
import { NewCourseForm } from '../components/NewCourseForm';
import { NewNoteButton, NoteList } from '../components/NoteList';
import { Shelf } from '../components/Shelf';
import { getLastBackupAt } from '../data/backup';
import { daySummary, nextStep } from '../data/dashboard';
import { listCardProgress, listCards, listDecks } from '../data/flashcards';
import { isDue, isWeak } from '../data/flashcardRules';
import { listCheckpoints, listLessons, listProgress } from '../data/guided';
import { howLongAgo, recommendNext, whereYouLeftOff } from '../data/mastery';
import { withoutLegacySamples } from '../data/legacySampleLesson';
import { listNotes } from '../data/notes';
import { listAllTopics, listPracticeAttempts, listPracticeQuestions, listPracticeSets } from '../data/practice';
import { accuracyOf, latestAnswers, mistakesIn, weakTopics } from '../data/practiceRules';
import { topicLabeler } from './PracticePage';
import { listCalendarEvents, setEventCompleted } from '../data/calendar';
import { classClosures, describeTime, noClassesOn, todaysPlan, weekdayOf } from '../data/calendarRules';
import { dayOf, streaksFrom } from '../data/progressRules';
import { listStudyDays } from '../data/studyLog';
import { PRIORITY_MODE_LABEL, rankWork } from '../data/priorityRules';
import { savedMode, savedPinned, savedWeights } from '../data/priorityChoice';
import { listAllGradeCategories } from '../data/grades';
import { formatDuration, listStudyTime, secondsByDate } from '../data/studyTime';
import { listExamResults } from '../data/exams';
import { listPlannerItems, setPlannerStatus } from '../data/planner';
import { comparePlanner, describeDue, groupOf, isDone, localNow } from '../data/plannerRules';
import { SCHOOL_WEEK, classesOnDay, dayLabel, rotationDayOn, useSchool, useSchoolWords } from '../data/schoolLevel';
import { classSlots, getTimetable, timetableUsed } from '../data/timetable';
import { withinScheduleBounds } from '../data/scheduleBounds';
import { datesThatDontMoveTheCycle, describeSpecial, listSpecialDays, slotsAfterSpecial, specialOn } from '../data/specialDays';
import { listUnfinished } from '../data/recordings';
import { getStorageStatus, listCourses, listMaterials, requestKeepFiles } from '../data/store';
import type { Course, PlannerItem } from '../data/types';
import { useLive } from '../data/useLive';
import { MissedStudy, StartStudying, WeekLookBack, WeekWorkload } from '../components/WeekPlan';
import { lastWeek, missedStudyBlocks, startStudying, weekWorkload } from '../data/workloadRules';
import { loadPracticeSession, savedQuestionIds } from '../data/practice';
import { StudySuggestions } from '../components/StudySuggestions';
import { TimeBudgetPlan } from '../components/TimeBudgetPlan';
import { cleanSteps } from '../data/stepRules';
import { loadReviewSession, REVIEW_RESUME_MS } from '../data/flashcards';
import { totalsByDay } from '../data/progressRules';
import { setDisplayPref, useDisplayPrefs } from '../data/displayPrefs';
import { NAV_ICONS } from '../components/NavIcons';

const isZero = (value: string | number) => value === 0 || value === '—' || value === '0m';

const BACKUP_REMINDER_MS = 14 * 24 * 60 * 60 * 1000;
const SHOWN_ROWS = 8;

const shortWhen = (text: string) => {
  const words = text.replace(/^Due /, '');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

function DeadlineRows({ items, courses }: { items: PlannerItem[]; courses: Course[] }) {
  const [failure, setFailure] = useState('');
  const now = localNow();
  return (
    <>
      {failure && <p className="error" role="alert">{failure}</p>}
      <ul className="dash-rows">
        {items.map((item) => (
          <li key={item.id} className="dash-row" data-testid="dash-row">
            <span className="dash-when">{shortWhen(describeDue(item, now))}</span>
            <Link className="dash-what" to={`/planner/${item.id}`}>{item.title}</Link>
            <span className="dash-next">{nextStep(item)}</span>
            <span className={item.priority === 'High' ? 'dash-priority high' : 'dash-priority'}>{item.priority === 'Normal' ? '' : item.priority}</span>
            <span className="dash-from">{courses.find((course) => course.id === item.courseId)?.name ?? item.type}</span>
            <button
              className="button dash-done"
              aria-label={`Mark ${item.title} done`}
              onClick={() => {
                setFailure('');
                setPlannerStatus(item.id, 'Completed').catch((error: Error) => setFailure(`That wasn't saved. ${error.message}`));
              }}
            >Done</button>
          </li>
        ))}
      </ul>
    </>
  );
}

function ViewModeButton({ simple }: { simple: boolean }) {
  return (
    <>
      <span className="today-view-status" role="status">{simple ? 'Simple Mode is on' : ''}</span>
      <button className="button quiet today-view-switch" type="button" onClick={() => setDisplayPref('workspaceView', simple ? 'full' : 'simple')}>
        {simple ? 'Switch to Full view' : 'Try Simple Mode'}
      </button>
    </>
  );
}

export function TodayPage() {
  const { start, activeStep } = useWalkthrough();
  const [showFirstCourse, setShowFirstCourse] = useState(false);
  const [askedToKeep, setAskedToKeep] = useState(false);
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setClock(new Date());
    const interval = window.setInterval(tick, 30_000);
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(interval); document.removeEventListener('visibilitychange', tick); };
  }, []);
  const { data, error } = useLive(async () => {
    const [courses, materials, storage, unfinished, notes, lastBackup] = await Promise.all([listCourses(), listMaterials(), getStorageStatus(), listUnfinished(), listNotes(), getLastBackupAt()]);
    const [lessons, checkpoints, progress, plannerItems, gradeCategories] = await Promise.all([listLessons(), listCheckpoints(), listProgress(), listPlannerItems(), listAllGradeCategories()]);
    const [decks, cards, cardProgress] = await Promise.all([listDecks(), listCards(), listCardProgress()]);
    const [practiceSets, practiceQuestions, practiceAttempts, topics] = await Promise.all([listPracticeSets(), listPracticeQuestions(), listPracticeAttempts(), listAllTopics()]);
    const [calendarEvents, studyDays, examResults, studyTime, focusSessions] = await Promise.all([listCalendarEvents(), listStudyDays(), listExamResults(), listStudyTime(), listFocusSessions()]);
    const [practiceSession, reviewSession, savedIds, timetable, specialDays] = await Promise.all([loadPracticeSession(), loadReviewSession(), savedQuestionIds(), getTimetable(), listSpecialDays()]);
    return { focusSessions, timetable, specialDays, savedIds, practiceSession, reviewSession, gradeCategories, calendarEvents, studyDays, examResults, studyTime, practiceSets, practiceQuestions, practiceAttempts, topics, courses, materials, storage, unfinished, notes, lastBackup, plannerItems, decks, cards, cardProgress, progress, next: recommendNext(import.meta.env.VITE_STUDY_FIXTURES === '1' || import.meta.env.VITE_ACCOUNT_BACKEND === 'test' ? lessons : withoutLegacySamples(lessons, checkpoints), checkpoints, progress) };
  }, [askedToKeep]);

  // Read with the other hooks, above the early exits: a hook after one of those would be read
  // only sometimes, which React doesn't allow.
  const school = useSchool();
  const words = useSchoolWords();
  const { workspaceView, todayShortcuts } = useDisplayPrefs();
  const simple = workspaceView === 'simple';
  const compactWelcome = simple && !activeStep;
  const firstCourseNoun = school.level === 'elementary' ? 'subject' : words.course;

  if (error) return <div className="page"><h1>Today</h1><p className="error" role="alert">Your {words.courses} couldn't be loaded. {error.message}</p></div>;
  if (!data) return <p className="page muted">Loading…</p>;
  const { focusSessions, timetable, specialDays, savedIds, practiceSession, reviewSession, gradeCategories, courses, materials, storage, unfinished, notes, lastBackup, next, plannerItems, decks, cards, cardProgress, progress, practiceSets, practiceQuestions, practiceAttempts, topics, calendarEvents, studyDays, examResults, studyTime } = data;

  /*
   * Where they left off in whatever is being suggested. Study Forge already brought them back to
   * the exact question; saying so on the card is what makes picking it up again feel like picking
   * it up rather than starting again.
   */
  const nextRecord = next ? progress.get(next.checkpoint.id) : undefined;
  const leftOff = next && nextRecord ? whereYouLeftOff(next.checkpoint, nextRecord) : '';
  const ago = nextRecord ? howLongAgo(nextRecord.lastStudiedAt, Date.now()) : '';
  const nextLeftOff = leftOff ? (ago ? `${leftOff} · ${ago}` : leftOff) : '';
  const backupDue = (materials.length > 0 || notes.length > 0) && (lastBackup === null || Date.now() - lastBackup > BACKUP_REMINDER_MS);

  if (courses.length === 0 && materials.length === 0 && unfinished.length === 0 && notes.length === 0 && plannerItems.length === 0 && cards.length === 0 && decks.length === 0 && practiceSets.length === 0 && calendarEvents.length === 0) {
    return (
      <div className="page welcome today-welcome">
        <div className="today-welcome-intro">
          <p className="today-kicker">Get set up</p>
          <h1>{compactWelcome ? 'Choose one thing to start' : `Start with one ${firstCourseNoun}`}</h1>
          <p>{compactWelcome ? 'Your setup form stays out of the way until you need it.' : 'Keep your files, notes, and recordings together in one place. You can add the rest later.'}</p>
          <DailyGreeting />
          <div className="today-view-controls"><ViewModeButton simple={simple} /></div>
        </div>
        {compactWelcome && <div className="session-actions today-first-actions">
          <button type="button" className="button primary" aria-controls="today-first-course" aria-expanded={showFirstCourse}
            onClick={() => setShowFirstCourse(open => !open)}>
            {showFirstCourse ? 'Close form' : 'Add your first ' + firstCourseNoun}
          </button>
        </div>}
        <div id="today-first-course" hidden={compactWelcome && !showFirstCourse}><NewCourseForm simple /></div>
        <div className="first-run-other">
          <p className="muted small">You don’t need a {words.course} to get started.</p>
          <div className="row-actions">
            <NewNoteButton label="Write a note first" />
            <button className="button quiet" onClick={start}>New here? Take the walkthrough</button>
          </div>
        </div>
      </div>
    );
  }

  const now = localNow(clock);
  const sorted = [...plannerItems].sort(comparePlanner);
  const overdue = sorted.filter((item) => groupOf(item, now) === 'overdue');
  const dueThisWeek = sorted.filter((item) => ['today', 'tomorrow', 'week'].includes(groupOf(item, now)));
  // Today's Plan uses the very same ranking engine, and the student's saved choice, as the Planner.
  // Two formulas would eventually disagree with each other in front of them.
  const order = savedMode();
  const dueSoon = order === 'due'
    ? dueThisWeek
    : rankWork(dueThisWeek, { mode: order, today: now.date, weights: savedWeights(), pinned: savedPinned(), categories: gradeCategories }).ranked.map((entry) => entry.item);
  const dueCards = cards.filter((card) => isDue(cardProgress.get(card.id), now.date));
  const weakCards = cards.filter((card) => isWeak(cardProgress.get(card.id)));
  const decksDue = decks
    .map((deck) => ({ deck, due: dueCards.filter((card) => card.deckId === deck.id).length }))
    .filter((entry) => entry.due > 0)
    .sort((a, b) => b.due - a.due);
  const toReview = [...progress.values()].filter((entry) => entry.status === 'needs-review').length;
  const practiceAccuracy = accuracyOf([...latestAnswers(practiceAttempts).values()]);
  const practiceMistakes = mistakesIn(practiceQuestions, practiceAttempts);
  const weak = weakTopics(practiceQuestions, practiceAttempts, topicLabeler(practiceSets, topics));
  const plan = todaysPlan(calendarEvents, now.date);
  const noClasses = noClassesOn(calendarEvents, now.date);
  const studied = new Set<string>([
    ...studyDays.map((entry) => entry.date),
    ...focusSessions.map((entry) => entry.date),
    ...practiceAttempts.map((attempt) => dayOf(attempt.at)),
    ...examResults.map((result) => dayOf(result.finishedAt)),
    ...[...cardProgress.values()].map((entry) => dayOf(entry.lastReviewedAt)),
    ...[...progress.values()].map((entry) => dayOf(entry.lastStudiedAt)),
  ]);
  const streak = streaksFrom(studied, now.date);
  const secondsToday = secondsByDate(studyTime).get(now.date) ?? 0;
  // Prompt 8: the same ranking as the Planner, over all open dated work, for the week and Start Studying.
  const openDated = sorted.filter((item) => item.dueDate && groupOf(item, now) !== 'done');
  const rankedOpen = order === 'due'
    ? openDated
    : rankWork(openDated, { mode: order, today: now.date, weights: savedWeights(), pinned: savedPinned(), categories: gradeCategories }).ranked.map((entry) => entry.item);
  const week = weekWorkload(rankedOpen, calendarEvents, now.date);
  const missed = missedStudyBlocks(calendarEvents, now);
  const firstWork = overdue.length > 0 ? rankedOpen.find((item) => groupOf(item, now) === 'overdue') : dueSoon[0];
  const usedSets = new Set(practiceQuestions.map(question => question.setId));
  const questionIds = new Set(practiceQuestions.map(question => question.id));
  const practiceCourses = new Set(practiceSets.filter(set => usedSets.has(set.id)).map(set => set.courseId));
  const savedPracticeFor = (item: PlannerItem) =>
    item.courseId && practiceCourses.has(item.courseId) ? scopedPath('/practice', item.courseId) : null;
  const resumablePractice = practiceSession && !practiceSession.endedEarly &&
    practiceSession.questionIds.slice(practiceSession.position).some(id => questionIds.has(id))
    ? { url: practiceSession.url, position: practiceSession.position, total: practiceSession.questionIds.length }
    : null;
  const choice = startStudying({
    practice: resumablePractice,
    review: reviewSession ? { url: reviewSession.url, left: reviewSession.cardIds.length, savedAt: reviewSession.savedAt } : null,
    reviewResumeMs: REVIEW_RESUME_MS,
    nowMs: Date.now(),
    cardsDue: dueCards.length,
    topWork: firstWork ? { id: firstWork.id, title: firstWork.title, isTest: firstWork.type === 'Exam' || firstWork.type === 'Quiz', group: groupOf(firstWork, now), practicePath: savedPracticeFor(firstWork) } : null,
    nextCheckpoint: next ? { id: next.checkpoint.id, title: next.checkpoint.title } : null,
    hasPracticeQuestions: practiceQuestions.length > 0,
  });
  const summary = daySummary({
    overdue: overdue.length,
    dueSoon: dueSoon.length,
    cardsDue: dueCards.length,
    firstOverdue: overdue.length ? firstWork?.title : undefined,
    firstDue: dueSoon[0]?.title,
    nextLesson: next?.checkpoint.title,
  });
  // The summary and main action should not tell the student to start two different things.
  const summaryMatchesAction = firstWork
    ? choice.to === `/planner/${firstWork.id}` || choice.label === `Practise for ${firstWork.title}`
    : dueCards.length > 0 ? choice.label.startsWith('Review ') : choice.label.startsWith('Study ');
  const summaryText = summaryMatchesAction
    ? summary
    : summary.replace(/\. (?:Start with|You could study) [\s\S]*$/, '.');
  const look = lastWeek({
    today: now.date,
    studiedDays: studied,
    cardReviewsByDay: new Map([...totalsByDay(studyDays)].map(([date, totals]) => [date, totals.cards])),
    attempts: practiceAttempts.map((attempt) => ({ at: dayOf(attempt.at), result: attempt.result })),
    plannerItems,
    secondsByDay: secondsByDate(studyTime),
  });
  const reviewedToday = [...cardProgress.values()].filter((entry) => entry.lastReviewedAt && dayOf(entry.lastReviewedAt) === now.date).length;
  const [year, month, day] = now.date.split('-').map(Number);
  const dateWords = formatWhen(new Date(year, month - 1, day), { weekday: 'long', month: 'long', day: 'numeric' });

  const tiles = [
    { label: 'Due in 7 days', value: dueSoon.length, to: '/planner', id: 'due' },
    { label: 'Overdue', value: overdue.length, to: '/planner', id: 'overdue' },
    { label: 'Flashcards due', value: dueCards.length, to: dueCards.length > 0 ? '/cards/review' : '/cards', id: 'cards' },
    { label: 'Weak cards', value: weakCards.length, to: '/cards', id: 'weak' },
    { label: 'Practice accuracy', value: practiceAccuracy === null ? '—' : `${practiceAccuracy}%`, to: '/practice', id: 'practice' },
    { label: 'Lessons to review', value: toReview, to: '/study', id: 'lessons' },
    { label: 'Study streak', value: streak.current, to: '/progress', id: 'streak' },
    { label: 'Studied today', value: formatDuration(secondsToday), to: '/progress', id: 'time-today' },
  ];

  // On a block schedule, which day of the cycle this is — the first thing such a student checks.
  // A day the school didn't count is left out of the cycle's reckoning, so the letter shown is the
  // one the school actually used rather than one that has quietly slipped along.
  const special = specialOn(specialDays, now.date);
  const schoolIsClosed = special?.effect === 'no-classes' || noClasses.length > 0;
  const timetableIsInDate = !(timetable?.referenceOnly && !timetable.bounds) && withinScheduleBounds(now.date, timetable?.bounds);
  const blockDay = school.level !== 'college' && school.rotation && !schoolIsClosed && timetableIsInDate
    ? rotationDayOn(school.rotation, now.date, datesThatDontMoveTheCycle(specialDays, classClosures(calendarEvents)))
    : null;
  // Which classes meet today. Shown only once the student has said which days any class meets:
  // before that every class meets every day, and a line listing all of them would say nothing.
  const anyDaysSet = courses.some((course) => (course.meetsOn ?? []).length > 0);
  const meetingToday = blockDay === null || !anyDaysSet ? [] : classesOnDay(courses, blockDay);
  // A filled-in schedule is the better answer and wins: it knows the order of the day, not just
  // which classes are in it. The ticked-days version stays for anyone who hasn't filled one in.
  const named = (id: string) => courses.find((course) => course.id === id)?.name ?? '';
  const scheduleDay = school.rotation ? blockDay : SCHOOL_WEEK.includes(weekdayOf(now.date)) ? 0 : null;
  const useDailySchedule = school.level !== 'college' && timetableUsed(timetable);
  const todaySlots = !schoolIsClosed && timetableIsInDate && useDailySchedule && timetable
    ? slotsAfterSpecial(classSlots(timetable, scheduleDay, courses.map((course) => course.id)), special)
    : [];
  const simpleWork = [...overdue, ...dueSoon].slice(0, 3);
  const weekHours = week.reduce((value, day) => value + day.estimatedHours, 0);
  const weekUnestimated = week.reduce((value, day) => value + day.unestimated, 0);
  const sourceCourse = firstWork?.courseId && courses.find((course) => course.id === firstWork.courseId);
  const linkedSource = materials.find((material) => firstWork?.materialIds?.includes(material.id));
  const simpleHeading = school.level === 'middle' ? 'My checklist' : school.level === 'high' ? `What’s due across ${words.courses}` : 'Workload and sources';
  return (
    <div className="page dashboard today-dashboard">
      <header className="today-hero">
        <h1>Today: {dateWords}{blockDay !== null ? <span className="block-day" data-testid="block-day"> · {dayLabel(school.rotation, blockDay)} day</span> : null}</h1>
        {special && (
          <p className="muted small" data-testid="special-today">
            <b>{describeSpecial(special, timetable?.periodNames ?? [])}</b>
          </p>
        )}
        {todaySlots.length > 0 ? (
          <p className="muted small" data-testid="schedule-today">
            {todaySlots
              .map((slot) => `${slot.name}: ${named(slot.courseId)}${slot.time?.start ? ` (${slot.time.start})` : ''}`)
              .join(' · ')}
          </p>
        ) : !useDailySchedule && !schoolIsClosed && meetingToday.length > 0 && (
          <p className="muted small" data-testid="classes-today">
            {words.Courses} today: {meetingToday.map((course) => course.name).join(', ')}
          </p>
        )}
        <DailyGreeting />
        <p className="dash-lead" data-testid="day-summary">{simple && !activeStep ? 'Pick up with one next step. Find your schedule and work below.' : summaryText}</p>
        <StartStudying choice={choice} />
        <div className="today-view-controls"><ViewModeButton simple={simple} /></div>
      </header>

      {(unfinished.length > 0 || backupDue || (materials.length > 0 && storage.persisted === false)) && (
        <div className="today-alerts" role="group" aria-label="Storage and recording reminders">
          {unfinished.length > 0 && (
            <p className="notice">
              A recording was interrupted, and what was captured is safe. <Link to="/record">Save or discard it</Link>
            </p>
          )}
          {backupDue && (
            <p className="notice" data-testid="backup-reminder">
              {lastBackup === null ? "You haven't backed up yet." : "It's been a while since your last backup."} Unless you sync them through Google Drive, your files are only on this device. <Link to="/settings/account?go=backup">Create a backup</Link>
            </p>
          )}
          {materials.length > 0 && storage.persisted === false && (
            <p className="notice">
              Your browser may clear saved files if this device runs low on space.{' '}
              <button className="text-button inline-action" onClick={async () => { await requestKeepFiles(); setAskedToKeep(true); }}>Ask to keep them</button>
              {askedToKeep && <span> The browser didn't agree yet. It may need you to use the site more or install it.</span>}
            </p>
          )}
        </div>
      )}

      <DailyHomePlan now={now} events={calendarEvents} work={sorted} courses={courses} materials={materials} schoolIsClosed={schoolIsClosed}
        classes={todaySlots.length ? todaySlots.map((slot, index) => ({
          key: `slot-${index}-${slot.courseId}`, title: named(slot.courseId), courseId: slot.courseId,
          startTime: slot.time?.start ?? '', endTime: slot.time?.end ?? '',
        })) : meetingToday.map(course => ({
          key: 'class-' + course.id, title: course.name, courseId: course.id, startTime: '', endTime: '',
        }))} />

      {todayShortcuts !== 'hidden' && <nav className="dash-actions today-shortcuts" data-full-dashboard aria-label="Quick actions">
        <span className="today-shortcuts-label" aria-hidden="true">Quick actions</span>
        {todayShortcuts === 'planning' ? <>
          <Link className="button" to="/planner/new">Add a deadline</Link>
          <Link className="button" to="/calendar">Open calendar</Link>
          <Link className="button" to="/courses">Open {words.courses}</Link>
          <Link className="button" to="/planner">Open planner</Link>
        </> : todayShortcuts === 'study' ? <>
          <Link className="button" to="/study/create">Make study materials</Link>
          <Link className="button" to="/cards">Open flashcards</Link>
          <Link className="button" to="/practice">Open practice</Link>
          <NewNoteButton label="Write a note" />
        </> : <>
          <Link className="button" to="/library">Add a file</Link>
          <Link className="button" to="/planner/new">Add a deadline</Link>
          <NewNoteButton label="Write a note" />
          <Link className="button" to="/record">Record a lecture</Link>
        </>}
      </nav>}

      {simple && (
        <section className="dash-card today-simple-tools" aria-labelledby="simple-today-tools">
          {school.level === 'elementary' ? (
            <>
              <h2 id="simple-today-tools">My school day</h2>
              <div className="today-simple-links">
                <Link to="/calendar/my-schedule">{NAV_ICONS['/calendar']} My schedule</Link>
                <Link to="/planner">{NAV_ICONS['/planner']} My work</Link>
                <Link to="/practice">{NAV_ICONS['/practice']} Practice at my pace</Link>
              </div>
            </>
          ) : (
            <>
              <h2 id="simple-today-tools">{simpleHeading}</h2>
              {school.level === 'college' && weekHours > 0 && (
                <p className="muted">{formatDuration(Math.round(weekHours * 3600))} estimated for the next 7 days{weekUnestimated ? `; ${weekUnestimated} without an estimate` : ''}.</p>
              )}
              {simpleWork.length > 0 ? <DeadlineRows items={simpleWork} courses={courses} /> : <p className="muted">Nothing overdue or due in the next 7 days.</p>}
              <div className="today-simple-links">
                <Link to="/planner">{NAV_ICONS['/planner']} All work</Link>
                <Link to="/calendar">{NAV_ICONS['/calendar']} Schedule</Link>
                <Link to="/practice">{NAV_ICONS['/practice']} Untimed practice</Link>
                {school.level === 'college' && (linkedSource
                  ? <Link to={`/files/${encodeURIComponent(linkedSource.id)}`}>{NAV_ICONS['/library']} Open linked source</Link>
                  : sourceCourse
                    ? <Link to={`/courses/${encodeURIComponent(sourceCourse.id)}`}>{NAV_ICONS['/library']} {words.Course} materials</Link>
                    : materials.length > 0 && <Link to="/library">{NAV_ICONS['/library']} Saved materials</Link>)}
              </div>
            </>
          )}
        </section>
      )}

      <section className="today-group" data-full-dashboard aria-label="Plan and deadlines">
        <p className="today-kicker" aria-hidden="true">Plan and deadlines</p>
        <div className="dash-grid">
          <section className="dash-card" aria-labelledby="plan-heading" data-testid="today-plan">
            <div className="section-head">
              <h2 id="plan-heading">Today's plan</h2>
              <Link className="button" to="/calendar">See calendar</Link>
            </div>
            <p className="dash-note">Classes and plans still left today.</p>
            {special?.effect !== 'no-classes' && noClasses.map((event) => <p key={event.id} className="notice">No classes today: {event.title}</p>)}
            {plan.length > 0
              ? (
                <ul className="dash-rows">
                  {plan.slice(0, SHOWN_ROWS).map((event) => (
                    <li key={event.id} className="dash-simple-row">
                      <span className="dash-when">{describeTime(event)}</span>
                      <Link className="dash-what" to={`/calendar/event/${event.id}`}>{event.title}</Link>
                      <button className="button dash-done" aria-label={`Mark ${event.title} completed`} onClick={() => { void setEventCompleted(event.id, true); }}>Done</button>
                    </li>
                  ))}
                </ul>
              )
              : <p className="muted">{calendarEvents.length > 0 ? 'Nothing left on your plan today.' : <>Nothing here yet. <Link to="/calendar/my-schedule">Open My Schedule</Link>.</>}</p>}
          </section>

          <section className="dash-card" aria-labelledby="due-heading" data-testid="due-soon">
            <div className="section-head">
              <h2 id="due-heading">Upcoming deadlines</h2>
              <Link className="button" to="/planner">Open Planner</Link>
            </div>
            <p className="dash-note">Everything due in the next 7 days{order === 'due' ? ', soonest first.' : ', in your Planner order.'}</p>
            {dueSoon.length > 0
              ? <DeadlineRows items={dueSoon.slice(0, SHOWN_ROWS)} courses={courses} />
              : <p className="muted">Nothing due in the next 7 days.</p>}
            {dueSoon.length > SHOWN_ROWS && <p className="muted">And {dueSoon.length - SHOWN_ROWS} more in your Planner.</p>}
            {dueSoon.length > 1 && (
              <p className="muted small" data-testid="today-order">
                In your order: {PRIORITY_MODE_LABEL[order]}. <Link to="/planner">Change it in the Planner</Link>.
              </p>
            )}
          </section>

          <section className={`dash-card dash-wide${overdue.length ? ' today-overdue' : ''}`} aria-labelledby="overdue-heading" data-testid="overdue">
            <h2 id="overdue-heading">Overdue work</h2>
            <p className="dash-note">Items past their due date that are still open. Mark any you’ve already finished as done.</p>
            {overdue.length > 0
              ? <DeadlineRows items={overdue} courses={courses} />
              : <p className="muted">Nothing overdue.</p>}
          </section>

          <TimeBudgetPlan items={plannerItems} mode={order} weights={savedWeights()} pinned={savedPinned()} categories={gradeCategories} now={now} />
          <WeekWorkload days={week} today={now.date} courses={courses} />
          <MissedStudy blocks={missed} today={now.date} />
        </div>
      </section>

      <section className="today-group" data-full-dashboard aria-label="Study and review">
        <p className="today-kicker" aria-hidden="true">Study and review</p>
        <StudySuggestions
          inputs={{
            today: now.date,
            primaryTo: choice.to,
            pausedPractice: resumablePractice,
            pausedReview: reviewSession && Date.now() - (reviewSession.savedAt ?? 0) < REVIEW_RESUME_MS ? { url: reviewSession.url, left: reviewSession.cardIds.length } : null,
            cardsDue: dueCards.length,
            tests: plannerItems.filter((item) => !isDone(item) && item.dueDate && (item.type === 'Exam' || item.type === 'Quiz')).map((item) => ({ id: item.id, title: item.title, dueDate: item.dueDate, practicePath: savedPracticeFor(item) })),
            hasPracticeQuestions: practiceQuestions.length > 0,
            savedQuestions: savedIds.filter((id) => practiceQuestions.some((question) => question.id === id)).length,
            mistakes: practiceMistakes.length,
            weakTopic: weak[0] ? { label: weak[0].label, answered: weak[0].answered, percent: weak[0].percent } : null,
            lessonsToReview: toReview,
            nextCheckpoint: next ? { id: next.checkpoint.id, title: next.checkpoint.title } : null,
            steps: plannerItems.filter((item) => !isDone(item)).flatMap((item) => {
              const step = cleanSteps(item.steps).find((entry) => !entry.done);
              return step ? [{ itemId: item.id, itemTitle: item.title, stepId: step.id, stepTitle: step.title, targetDate: step.targetDate }] : [];
            }),
          }}
        />
        <div className="dash-grid">
          <section className="dash-card today-study-card" aria-labelledby="cards-heading" data-testid="today-cards">
            <div className="section-head">
              <h2 id="cards-heading">Flashcards</h2>
            </div>
            <p className="dash-note">Cards that are new or due today.</p>
            {dueCards.length > 0 && (
              <>
                <ul className="dash-rows">
                  {decksDue.slice(0, 5).map(({ deck, due }) => (
                    <li key={deck.id} className="dash-simple-row">
                      <Link className="dash-what" to={`/cards/${deck.id}`}>{deck.name}</Link>
                      <span className="dash-next">{due} due</span>
                    </li>
                  ))}
                </ul>
                <p className="session-actions"><Link className="button primary" to="/cards/review">Review {dueCards.length} {dueCards.length === 1 ? 'flashcard' : 'flashcards'}</Link></p>
              </>
            )}
            {dueCards.length === 0 && <p className="muted">{cards.length > 0 ? 'Nothing due today.' : 'No cards yet.'}</p>}
            <div className="session-actions today-study-card-actions"><Link className="button" to="/cards">{decks.length ? 'Open flashcards' : 'Make your first deck'}</Link></div>
          </section>

          <section className="dash-card today-study-card" aria-labelledby="practice-heading" data-testid="today-practice">
            <div className="section-head">
              <h2 id="practice-heading">Practice</h2>
            </div>
            <p className="dash-note">Your weakest topics, from your latest answers.</p>
            {weak.length > 0 && (
              <ul className="dash-rows">
                {weak.slice(0, 4).map((topic) => (
                  <li key={topic.label} className="dash-simple-row">
                    <Link className="dash-what" to={`/practice/session?mode=topic&topic=${encodeURIComponent(topic.label)}`}>{topic.label}</Link>
                    <span className="dash-next">{topic.percent}%</span>
                  </li>
                ))}
              </ul>
            )}
            {practiceMistakes.length > 0 && <p className="session-actions"><Link className="button primary" to="/practice/session?mode=mistakes">Review {practiceMistakes.length} {practiceMistakes.length === 1 ? 'mistake' : 'mistakes'}</Link></p>}
            {practiceMistakes.length === 0 && <p className="muted">{practiceQuestions.length > 0 ? 'No mistakes to review.' : 'No questions yet.'}</p>}
            <div className="session-actions today-study-card-actions"><Link className="button" to="/practice">{practiceSets.length ? 'Open practice' : 'Make your first set'}</Link></div>
          </section>

          <section className="dash-card next-up today-study-card" aria-labelledby="next-heading" data-testid="next-up">
            <div className="section-head">
              <h2 id="next-heading">Study next</h2>
            </div>
            {next
              ? (
                <>
                  {/* A suggestion to review goes to the review, not back into the lesson. */}
                  <p className="dash-next-title">
                    <Link to={next.review ? `/study/checkpoints/${next.checkpoint.id}/review` : `/study/checkpoints/${next.checkpoint.id}`}>{next.checkpoint.title}</Link>
                  </p>
                  <p className="muted">{next.lesson.title}. {next.reason}</p>
                  {/* If they were part-way through it, say where — it is the thing that makes it easy to start again. */}
                  {nextLeftOff && <p className="muted small" data-testid="next-left-off">{nextLeftOff}</p>}
                </>
              )
              : <p className="muted">No lessons waiting.</p>}
            <div className="session-actions today-study-card-actions"><Link className="button" to="/study">{next ? 'Open lessons' : 'Open Study'}</Link></div>
          </section>
        </div>
      </section>

      <section className="today-group" data-full-dashboard aria-label="Activity and progress">
        <p className="today-kicker" aria-hidden="true">Activity and progress</p>
        <div className="dash-tiles" role="group" aria-label="Activity and workload totals">
          {tiles.map((tile) => (
            // A zero is shown quieter, so the numbers that need something stand out.
            <Link key={tile.id} className={isZero(tile.value) ? 'dash-tile zero' : 'dash-tile'} to={tile.to} data-testid={`tile-${tile.id}`}>
              <b>{tile.value}</b>
              <span>{tile.label}</span>
            </Link>
          ))}
        </div>
        <div className="dash-grid">
          <WeekLookBack look={look} cardsToday={{ reviewed: reviewedToday, due: dueCards.length }} />

          <section className="dash-card dash-wide" aria-labelledby="counts-heading" data-testid="what-this-counts">
            {/* Folded away by default: it's reference, and the page is long without it. */}
            <details className="dash-counts">
            <summary><h2 id="counts-heading">What this counts</h2></summary>
            <p className="dash-note">Every number comes from what you've saved. Study Forge never makes up assignments or dates.</p>
            <dl className="dash-defs">
              <dt>Due and overdue</dt><dd>Planner items that aren't Submitted, Waiting for Grade, or Completed.</dd>
              <dt>Flashcards due</dt><dd>Cards you haven't reviewed yet, plus cards whose review date is today or earlier.</dd>
              <dt>Weak cards</dt><dd>Your last answer was Again, or you've pressed Again twice or more and haven't since pressed Good or Easy enough to recover.</dd>
              <dt>Practice accuracy</dt><dd>Your latest answer to each practice question. A partly right answer counts as half. Weak topics are under 70%.</dd>
              <dt>Lessons to review</dt><dd>Lesson checkpoints marked Needs review from your answers.</dd>
              <dt>Study streak</dt><dd>Days in a row with a flashcard review, a practice answer, a mock exam, lesson work, or a logged focus block.</dd>
            </dl>
            </details>
          </section>
        </div>
      </section>

      <section className="today-group" data-full-dashboard aria-label="Recent work">
        <p className="today-kicker" aria-hidden="true">Recent work</p>
        <div className="dash-grid">
          <section className="dash-card" aria-labelledby="recent-heading">
            <h2 id="recent-heading">Recent files</h2>
            {materials.length > 0
              ? <MaterialList materials={materials.slice(0, 4)} courses={courses} />
              : <p className="muted">No files yet. Open a course and add your first one, or use the <Link to="/library">Library</Link>.</p>}
          </section>

          {notes.length > 0 && (
            <section className="dash-card" aria-labelledby="recent-notes">
              <h2 id="recent-notes">Recent notes</h2>
              <NoteList notes={notes.slice(0, 4)} courses={courses} />
            </section>
          )}

          <RecentActivity />

          {courses.length > 0 && (
            <section className="dash-card dash-wide" aria-labelledby="shelf-heading">
              <h2 id="shelf-heading">Your {words.courses}</h2>
              <Shelf courses={courses} materials={materials} />
            </section>
          )}
        </div>
      </section>
    </div>
  );
}
