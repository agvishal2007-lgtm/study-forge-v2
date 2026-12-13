import { ReviewCreateLink, ReviewViewLinks } from '../components/WorkspaceViewLinks';
import { showsAdmissionsPrep, useSchool, useSchoolWords } from '../data/schoolLevel';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { createPracticeSet, listAllTopics, listPracticeAttempts, listPracticeQuestions, listPracticeSets, loadPracticeSession, savedQuestionIds } from '../data/practice';
import { accuracyOf, latestAnswers, mistakesIn, weakTopics, WEAK_BELOW_PERCENT } from '../data/practiceRules';
import { listAllCourses } from '../data/store';
import type { PracticeQuestion, PracticeSet, Topic } from '../data/types';
import { matchesCourseScope, scopedPath } from '../data/courseScope';
import { useLive } from '../data/useLive';
import { listPracticeRetries, unschedulePracticeRetry } from '../data/practiceRetries';
import { formatDate } from '../data/format';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** The name a weak topic goes by: the question's own topic, then its set's topic, then its set. */
export function topicLabeler(sets: PracticeSet[], topics: Topic[]) {
  return (question: PracticeQuestion) => {
    if (question.topic.trim()) return question.topic.trim();
    const set = sets.find((entry) => entry.id === question.setId);
    return topics.find((topic) => topic.id === set?.topicId)?.name ?? set?.name ?? 'Other';
  };
}

export function PracticePage() {
  const words = useSchoolWords();
  // Read with the other hooks, above any early exit.
  const level = useSchool().level;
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
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const checkTime = () => setNow(Date.now());
    const timer = window.setInterval(checkTime, 30_000);
    window.addEventListener('focus', checkTime);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', checkTime); };
  }, []);
  const { data, error } = useLive(async () => {
    const [sets, questions, attempts, courses, topics, session, saved, retries] = await Promise.all([
      listPracticeSets(), listPracticeQuestions(), listPracticeAttempts(), listAllCourses(), listAllTopics(), loadPracticeSession(), savedQuestionIds(), listPracticeRetries(),
    ]);
    return { sets, questions, attempts, courses, topics, session, saved, retries };
  });
  if (error) return <div className="page"><h1>Practice</h1><p className="error" role="alert">Your practice sets couldn't be loaded. {error.message}</p></div>;
  if (!data) return <p className="page muted">Loading…</p>;
  const { sets, questions, attempts, courses, topics, session } = data;
  const shownSets = sets.filter(set => matchesCourseScope(set.courseId, courseId));
  const scopedSetIds = new Set(shownSets.map(set => set.id));
  const scopedQuestions = questions.filter(question => scopedSetIds.has(question.setId));
  const scopedQuestionIds = new Set(scopedQuestions.map(question => question.id));
  const scopedAttempts = attempts.filter(attempt => scopedQuestionIds.has(attempt.questionId));
  const scopedCourse = courses.find(course => course.id === courseId);
  // An unrelated session must not masquerade as belonging to the course shown here.
  const unfinished = session && !session.endedEarly && session.position < session.questionIds.length
    && (!courseId || session.questionIds.slice(session.position).every(id => scopedQuestionIds.has(id))) ? session : null;
  const savedCount = data.saved.filter(id => scopedQuestionIds.has(id)).length;
  const latest = latestAnswers(scopedAttempts);
  const mistakes = mistakesIn(scopedQuestions, scopedAttempts);
  const weak = weakTopics(scopedQuestions, scopedAttempts, topicLabeler(sets, topics));
  const accuracy = accuracyOf([...latest.values()]);
  const questionById = new Map(scopedQuestions.map(question => [question.id, question]));
  const retries = data.retries.filter(retry => questionById.has(retry.questionId));
  const readyRetries = retries.filter(retry => retry.dueAt <= now).length;
  const nextRetry = retries.find(retry => retry.dueAt > now);
  const retryPath = scopedPath('/practice/session?mode=retry', courseId);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setFailure('Enter a name for the set.');
      return;
    }
    try {
      const set = await createPracticeSet(name, courseId && courseId !== 'none' ? courseId : null);
      navigate(`/practice/${set.id}`);
    } catch (problem) {
      setFailure(`The set wasn't created. ${(problem as Error).message}`);
    }
  };

  return (
    <div className="page">
      {/* The tab strip sits above the title, as on every other workspace page. */}
      <ReviewViewLinks active="practice" courseId={courseId} showCreate={false} />
      <header className="workspace-page-head">
        <div><span className="workspace-eyebrow">Review</span><h1>Practice</h1>
          <p className="muted">Try questions without your notes, then revisit what you missed.</p>
          {scopedCourse && <p className="muted small">Showing work for <Link to={`/courses/${encodeURIComponent(scopedCourse.id)}`}>{scopedCourse.name}</Link>.</p>}
          {unfinished && <p className="muted small">Question {unfinished.position + 1} of {unfinished.questionIds.length} in your current session</p>}
        </div>
        {unfinished && <Link className="button primary" to={unfinished.url} data-testid="resume-practice">Pick up where you left off</Link>}
      </header>
      <ReviewCreateLink active="practice" courseId={courseId} />
      <p className="session-actions"><Link className="button" to={scopedPath("/practice/combine", courseId)}>Combine practice sets</Link></p>
      {(sets.length > 0 || courseId) && (
        <label className="search">Show
          <select aria-label="Show" value={courseId} onChange={(event) => setCourseId(event.target.value)}>
            <option value="">All {words.courses}</option>
            {courses.filter((course) => course.status !== 'trashed').map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
            <option value="none">No {words.course}</option>
          </select>
        </label>
      )}
      {savedCount > 0 && <p className="session-actions"><Link className="button" to={scopedPath("/practice/session?mode=saved", courseId)} data-testid="saved-questions">Saved for later ({savedCount})</Link></p>}
      {retries.length > 0 && (
        <section aria-labelledby="scheduled-retries" data-testid="scheduled-retries">
          <h2 id="scheduled-retries">Scheduled retries</h2>
          {readyRetries > 0 && <p className="session-actions">
            <Link className="button primary" to={retryPath}>Retry {plural(readyRetries, 'question')}</Link>
          </p>}
          {nextRetry && <p className="muted">Next retry: {formatDate(nextRetry.dueAt)}.</p>}
          <details>
            <summary>Manage {plural(retries.length, 'scheduled question')}</summary>
            <ul className="planner-list">
              {retries.map(retry => (
                <li className="planner-row" key={retry.questionId}>
                  <div className="planner-main">
                    <strong>{questionById.get(retry.questionId)?.prompt}</strong>
                    <span className="planner-due">{retry.dueAt <= now ? 'Ready now' : formatDate(retry.dueAt)}</span>
                  </div>
                  <button type="button" className="text-button" aria-label={`Remove retry: ${questionById.get(retry.questionId)?.prompt}`}
                    onClick={() => void unschedulePracticeRetry(retry.questionId).catch(() => setFailure('The retry could not be removed. Try again.'))}>Remove</button>
                </li>
              ))}
            </ul>
          </details>
        </section>
      )}
      {latest.size > 0 && (
        <div className="dash-tiles practice-tiles">
          <div className="dash-tile" data-testid="practice-accuracy"><b>{accuracy}%</b><span>Accuracy</span></div>
          <div className="dash-tile"><b>{latest.size}</b><span>Questions answered</span></div>
          <div className="dash-tile" data-testid="practice-mistakes"><b>{mistakes.length}</b><span>To fix</span></div>
        </div>
      )}
      {mistakes.length > 0 && <p className="session-actions"><Link className="button" to={scopedPath("/practice/session?mode=mistakes", courseId)}>Review {plural(mistakes.length, 'mistake')}</Link></p>}
      {weak.length > 0 && (
        <section aria-labelledby="weak-heading" data-testid="weak-topics">
          <h2 id="weak-heading">Weak topics</h2>
          <p className="muted file-meta">Under {WEAK_BELOW_PERCENT}%, using your latest answer to each question. A partly right answer counts as half.</p>
          <ul className="planner-list">
            {weak.map((topic) => (
              <li key={topic.label} className="planner-row">
                <div className="planner-main">
                  <strong>{topic.label}</strong>
                  <span className="planner-due">{topic.percent}% across {plural(topic.answered, 'question')}</span>
                </div>
                <Link className="button" to={scopedPath(`/practice/session?mode=topic&topic=${encodeURIComponent(topic.label)}`, courseId)} aria-label={`Practice ${topic.label}`}>Practice</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <form className="inline-form" onSubmit={(event) => void create(event)} data-tour="new-practice">
        <label>New practice set<input value={name} onChange={(event) => { setName(event.target.value); setFailure(''); }} placeholder="Chapter 3 review" /></label>
        <button className={unfinished ? "button" : "button primary"} type="submit">Create set</button>
      </form>
      <nav className="workspace-tools" aria-label="Practice tools">
        <Link className="button" to={scopedPath("/cards/import?reading=1&output=quiz", courseId === "none" ? "" : courseId)}>Make a practice quiz from a reading</Link>
        {showsAdmissionsPrep(level) && !courseId && <span data-testid="prep-link"><Link className="button" to="/test-prep">SAT and PSAT practice</Link></span>}
      </nav>
      {failure && <p className="error" role="alert">{failure}</p>}
      {sets.length === 0 && <p className="muted planner-empty">No practice sets yet. Write your own questions, or make a set from study materials you select.</p>}
      {sets.length > 0 && shownSets.length === 0 && <p className="muted planner-empty">No practice sets for this course.</p>}
      <ul className="planner-list">
        {shownSets.map((set) => {
          const course = courses.find((entry) => entry.id === set.courseId);
          const inSet = questions.filter((question) => question.setId === set.id);
          const answered = inSet.map((question) => latest.get(question.id)).filter((answer) => answer !== undefined);
          const percent = accuracyOf(answered);
          return (
            <li key={set.id} className="planner-row" data-testid="set-row" style={{ '--spine': course?.color ?? 'var(--line)' } as React.CSSProperties}>
              <div className="planner-main">
                <Link to={`/practice/${set.id}`}>{set.name}</Link>
                <span className="planner-due">{plural(inSet.length, 'question')}{percent === null ? ', not practiced yet' : `, ${percent}% accuracy`}</span>
                {course && <span className="muted file-meta">{course.name}</span>}
              </div>
              {inSet.length > 0 && <Link className="button" to={`/practice/session?set=${set.id}`} aria-label={`Start ${set.name}`}>Start</Link>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
