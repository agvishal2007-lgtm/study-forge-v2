import { schoolWords } from '../data/schoolLevel';
import { listFocusSessions } from '../data/focusTimer';
import { Link } from 'react-router-dom';
import { listExamResults } from '../data/exams';
import { examScore } from '../data/examRules';
import { listCardProgress, listCards, listDecks } from '../data/flashcards';
import { isDue, isWeak } from '../data/flashcardRules';
import { listCheckpoints, listLessons, listProgress } from '../data/guided';
import { listPlannerItems } from '../data/planner';
import { isDone, localNow } from '../data/plannerRules';
import { listAllTopics, listPracticeAttempts, listPracticeQuestions, listPracticeSets } from '../data/practice';
import { accuracyOf, latestAnswers, mistakesIn, weakTopics } from '../data/practiceRules';
import { topicLabeler } from './PracticePage';
import { activityWeeks, dayOf, lastDays, streaksFrom, totalsByDay } from '../data/progressRules';
import { listAllCourses } from '../data/store';
import { listStudyDays } from '../data/studyLog';
import { formatDuration, listStudyTime, secondsByCourse, secondsByDate, secondsOverDates } from '../data/studyTime';
import { useLive } from '../data/useLive';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
const DAY_LETTERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function ProgressPage() {
  const { data, error } = useLive(async () => {
    const [courses, studyDays, attempts, questions, sets, exams] = await Promise.all([listAllCourses(), listStudyDays(), listPracticeAttempts(), listPracticeQuestions(), listPracticeSets(), listExamResults()]);
    const [cards, decks, cardProgress, lessons, checkpoints, progress, planner, studyTime] = await Promise.all([listCards(), listDecks(), listCardProgress(), listLessons(), listCheckpoints(), listProgress(), listPlannerItems(), listStudyTime()]);
    return { topics: await listAllTopics(), focusSessions: await listFocusSessions(), courses, studyDays, attempts, questions, sets, exams, cards, decks, cardProgress, lessons, checkpoints, progress, planner, studyTime };
  }, []);
  if (error) return <div className="page"><h1>Progress</h1><p className="error" role="alert">Your progress couldn't be loaded. {error.message}</p></div>;
  if (!data) return <p className="page muted">Loading…</p>;
  const { topics, focusSessions, courses, studyDays, attempts, questions, sets, exams, cards, decks, cardProgress, lessons, checkpoints, progress, planner, studyTime } = data;

  const today = localNow().date;
  const logged = totalsByDay(studyDays);
  const timeByDate = secondsByDate(studyTime);
  const timeByCourse = secondsByCourse(studyTime);
  const secondsToday = timeByDate.get(today) ?? 0;
  const answersOn = new Map<string, number>();
  for (const attempt of attempts) answersOn.set(dayOf(attempt.at), (answersOn.get(dayOf(attempt.at)) ?? 0) + 1);
  const studied = new Set<string>([
    ...logged.keys(),
    ...focusSessions.map((session) => session.date),
    ...answersOn.keys(),
    ...exams.map((exam) => dayOf(exam.finishedAt)),
    ...[...cardProgress.values()].map((entry) => dayOf(entry.lastReviewedAt)),
    ...[...progress.values()].map((entry) => dayOf(entry.lastStudiedAt)),
  ]);
  const streak = streaksFrom(studied, today);
  const week = lastDays(today, 7);
  const cardsThisWeek = week.reduce((sum, date) => sum + (logged.get(date)?.cards ?? 0), 0);
  const answersThisWeek = week.reduce((sum, date) => sum + (answersOn.get(date) ?? 0), 0);
  const secondsThisWeek = secondsOverDates(timeByDate, week);
  const weekTime = [...week].reverse().map((date) => ({ date, seconds: timeByDate.get(date) ?? 0 }));
  const peakWeekTime = Math.max(1, ...weekTime.map((day) => day.seconds));
  const daysThisMonth = lastDays(today, 30).filter((date) => studied.has(date)).length;

  const courseRows = courses.map((course) => {
    const courseLessons = new Set(lessons.filter((lesson) => lesson.courseId === course.id).map((lesson) => lesson.id));
    const courseCheckpoints = checkpoints.filter((checkpoint) => courseLessons.has(checkpoint.lessonId));
    const mastered = courseCheckpoints.filter((checkpoint) => progress.get(checkpoint.id)?.status === 'mastered').length;
    const courseDecks = new Set(decks.filter((deck) => deck.courseId === course.id).map((deck) => deck.id));
    const courseCards = cards.filter((card) => courseDecks.has(card.deckId));
    const courseSets = new Set(sets.filter((set) => set.courseId === course.id).map((set) => set.id));
    const courseQuestions = new Set(questions.filter((question) => courseSets.has(question.setId)).map((question) => question.id));
    const accuracy = accuracyOf([...latestAnswers(attempts.filter((attempt) => courseQuestions.has(attempt.questionId))).values()]);
    const work = planner.filter((item) => item.courseId === course.id);
    const latestExam = exams.filter((exam) => exam.courseId === course.id).sort((a, b) => b.finishedAt - a.finishedAt)[0];
    return {
      course,
      lessons: courseCheckpoints.length > 0 ? `${mastered} of ${courseCheckpoints.length} mastered` : '—',
      cards: courseCards.length > 0 ? `${courseCards.filter((card) => isDue(cardProgress.get(card.id), today)).length} due, ${courseCards.filter((card) => isWeak(cardProgress.get(card.id))).length} weak` : '—',
      practice: accuracy === null ? '—' : `${accuracy}%`,
      work: work.length > 0 ? `${work.filter(isDone).length} of ${work.length} done` : '—',
      exam: latestExam ? (examScore(latestExam.items) === null ? 'Needs checking' : `${examScore(latestExam.items)}%`) : '—',
      time: timeByCourse.has(course.id) ? formatDuration(timeByCourse.get(course.id) ?? 0) : '—',
    };
  });

  const tiles = [
    { id: 'current', label: 'Day streak', value: streak.current },
    ...(focusSessions.length ? [{ id: 'focus', label: 'Focus sessions, last 7 days', value: focusSessions.filter((session) => week.includes(session.date)).length }] : []),
    { id: 'longest', label: 'Longest streak', value: streak.longest },
    { id: 'month', label: 'Days studied, last 30', value: daysThisMonth },
    { id: 'time-today', label: 'Studied today', value: formatDuration(secondsToday) },
    { id: 'time-week', label: 'Study time, last 7 days', value: formatDuration(secondsThisWeek) },
    { id: 'cards', label: 'Cards reviewed, last 7 days', value: cardsThisWeek },
    { id: 'answers', label: 'Questions answered, last 7 days', value: answersThisWeek },
    { id: 'done', label: 'Planner items done', value: planner.filter(isDone).length },
  ];

  // What the numbers below suggest doing, each one a tap away. Nothing here is a prediction.
  const dueCount = cards.filter((card) => isDue(cardProgress.get(card.id), today)).length;
  const weakCount = cards.filter((card) => isWeak(cardProgress.get(card.id))).length;
  const mistakeCount = mistakesIn(questions, attempts).length;
  const nextUp = [
    ...(dueCount ? [{ to: '/cards/review', label: 'Review due cards', why: plural(dueCount, 'card') + ' due' }] : []),
    ...(weakCount ? [{ to: '/cards/review?mode=weak', label: 'Practice weak cards', why: plural(weakCount, 'card') + ' you keep missing' }] : []),
    ...(mistakeCount ? [{ to: '/practice/session?mode=mistakes', label: 'Fix practice mistakes', why: plural(mistakeCount, 'question') + ' to fix' }] : []),
    ...weakTopics(questions, attempts, topicLabeler(sets, topics)).slice(0, 3).map((topic) => ({
      to: '/practice/session?mode=topic&topic=' + encodeURIComponent(topic.label), label: 'Practice ' + topic.label, why: topic.percent + '% so far' })),
    ...lessons.filter((lesson) => checkpoints.some((checkpoint) => checkpoint.lessonId === lesson.id && progress.get(checkpoint.id)?.status === 'needs-review'))
      .slice(0, 3).map((lesson) => ({ to: '/study/lessons/' + encodeURIComponent(lesson.id), label: 'Go back to ' + lesson.title, why: 'A checkpoint needs review' })),
  ];

  return (
    <div className="page dashboard">
      <header className="workspace-page-head">
        <div><span className="workspace-eyebrow">Review</span><h1>Progress</h1>
        <p className="dash-lead" data-testid="streak-summary">
          {streak.studiedToday
            ? `You've studied today, and your streak is ${plural(streak.current, 'day')}.`
            : streak.current > 0
              ? `Your streak is ${plural(streak.current, 'day')}. Study today to keep it going.`
              : studied.size > 0 ? 'Study today to start a new streak.' : 'Review a flashcard, answer a question, work on a lesson, or log a focus block to start your streak.'}
        </p>
        </div>
      </header>
      <div className="dash-tiles" data-tour="progress-streak">
        {tiles.map((tile) => (
          <div key={tile.id} className="dash-tile" data-testid={`progress-${tile.id}`}>
            <b>{tile.value}</b>
            <span>{tile.label}</span>
          </div>
        ))}
      </div>
      <div className="dash-grid">
        {nextUp.length > 0 && <section className="dash-card dash-wide" aria-labelledby="next-heading" data-testid="work-on-next">
          <h2 id="next-heading">Work on next</h2>
          <ul className="dash-rows">
            {nextUp.map((entry) => <li key={entry.to + entry.label} className="dash-simple-row">
              <Link className="dash-what" to={entry.to}>{entry.label}</Link>
              <span className="dash-next">{entry.why}</span>
            </li>)}
          </ul>
        </section>}
        <section className="dash-card dash-wide" aria-labelledby="activity-heading">
          <h2 id="activity-heading">The last 12 weeks</h2>
          <p className="dash-note">A filled square is a day you studied.</p>
          <div className="activity" data-testid="activity" role="img" aria-label={`${plural([...studied].length, 'day')} studied in total`}>
            <div className="activity-labels" aria-hidden="true">{DAY_LETTERS.map((name, index) => <span key={name}>{index % 2 === 1 ? name : ''}</span>)}</div>
            {activityWeeks(today, 12).map((days, index) => (
              <div className="activity-week" key={index}>
                {days.map((date, dayIndex) => (
                  <i key={dayIndex} title={date ?? undefined} data-date={date ?? undefined} data-on={date && studied.has(date) ? 'true' : undefined} data-today={date === today ? 'true' : undefined} data-empty={date ? undefined : 'true'} />
                ))}
              </div>
            ))}
          </div>
        </section>
        <section className="dash-card dash-wide" aria-labelledby="studytime-heading" data-testid="study-time">
          <h2 id="studytime-heading">Study time this week</h2>
          <p className="dash-note">Active time on flashcards, practice, mock exams, and lessons. It's an estimate — it pauses when the tab is in the background or you stop interacting.</p>
          {secondsThisWeek > 0
            ? (
              <ul className="time-bars">
                {weekTime.map((day) => (
                  <li key={day.date} className="time-bar">
                    <span className="time-bar-day">{DAY_LETTERS[new Date(`${day.date}T00:00:00`).getDay()]}{day.date === today ? ' (today)' : ''}</span>
                    <span className="time-bar-track" aria-hidden="true"><i style={{ width: `${Math.round((day.seconds / peakWeekTime) * 100)}%` }} data-on={day.seconds > 0 ? 'true' : undefined} /></span>
                    <span className="time-bar-value">{formatDuration(day.seconds)}</span>
                  </li>
                ))}
              </ul>
            )
            : <p className="muted">No study time yet this week. It starts counting when you review flashcards, answer practice questions, take a mock exam, or work through a lesson.</p>}
        </section>
        <section className="dash-card dash-wide" aria-labelledby="courses-heading" data-testid="course-progress">
          <h2 id="courses-heading">By {schoolWords().course}</h2>
          {courseRows.length > 0
            ? (
              <div className="table-scroll">
                <table className="plan-table">
                  <thead><tr><th scope="col">Course</th><th scope="col">Lessons</th><th scope="col">Flashcards</th><th scope="col">Practice accuracy</th><th scope="col">Planner</th><th scope="col">Latest mock exam</th><th scope="col">Study time</th></tr></thead>
                  <tbody>
                    {courseRows.map((row) => (
                      <tr key={row.course.id}>
                        <th scope="row"><Link to={`/courses/${row.course.id}`}>{row.course.name}</Link></th>
                        {/* Beside another window or on a phone, each number carries its own name and dashes drop out. */}
                        {[['Lessons', row.lessons], ['Flashcards', row.cards], ['Practice accuracy', row.practice], ['Planner', row.work], ['Latest mock exam', row.exam], ['Study time', row.time]].map(([label, value]) => (
                          <td key={label} data-label={label} data-empty={value === '—' ? 'true' : undefined}>{value}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
            : <p className="muted">No courses yet. <Link to="/courses">Add your first course</Link>.</p>}
        </section>
        <section className="dash-card dash-wide" aria-labelledby="progress-counts">
          <h2 id="progress-counts">What this counts</h2>
          <p className="dash-note">Every number comes from what you've saved. Nothing here predicts a grade.</p>
          <dl className="dash-defs">
            <dt>A day you studied</dt><dd>A day with a flashcard review, a practice answer, a finished mock exam, or work in a lesson. Adding notes or files doesn't count.</dd>
            <dt>Study time</dt><dd>Active time on those same study screens. It pauses when the tab is in the background or you stop interacting, so it's an estimate, not a stopwatch. Each device adds its own, so two devices never overwrite each other.</dd>
            <dt>Streak</dt><dd>Days in a row you studied. Not having studied yet today doesn't end it.</dd>
            <dt>Older days</dt><dd>Practice and mock exams count from their saved dates. For days before this page was added, flashcards and lessons only show the latest day you worked on each one, so older streaks may look shorter than they were.</dd>
            <dt>Practice accuracy</dt><dd>Your latest answer to each question. A partly right answer counts as half.</dd>
          </dl>
        </section>
      </div>
    </div>
  );
}
