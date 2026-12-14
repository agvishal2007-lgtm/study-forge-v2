import { schoolWords } from '../../data/schoolLevel';
import { useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { createLesson, listCheckpoints, listLessons, listProgress } from '../../data/guided';
import { countLesson, recommendNext, STATUS_LABEL } from '../../data/mastery';
import { isSampleLesson } from '../../data/legacySampleLesson';
import { listAllCourses } from '../../data/store';
import { useLive } from '../../data/useLive';
import { matchesCourseScope, scopedPath } from '../../data/courseScope';
import { levelWordFor } from '../../data/courseKinds';

const STUDY_FIXTURES = import.meta.env.VITE_STUDY_FIXTURES === '1' || import.meta.env.VITE_ACCOUNT_BACKEND === 'test';

export function StudyPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const scope = params.get('course') ?? '';
  const example = STUDY_FIXTURES && !scope && params.get('examples') === '1';
  const [title, setTitle] = useState('');
  /*
   * Empty until the student has either picked a course that says what kind it is, or chosen a word
   * themselves. Kept as "their choice or nothing" rather than defaulted up front, so that picking
   * a course can still fill it in — and so that having typed a word themselves, choosing a course
   * never overwrites it.
   */
  const [label, setLabel] = useState('');
  const [courseId, setCourseId] = useState(scope === 'none' ? '' : scope);
  const [failure, setFailure] = useState('');
  const addingSample = useRef(false);
  const [sampleBusy, setSampleBusy] = useState(false);
  const { data, error } = useLive(async () => {
    const [courses, lessons, checkpoints, progress] = await Promise.all([listAllCourses(), listLessons(), listCheckpoints(), listProgress()]);
    return { courses, lessons, checkpoints, progress };
  });
  if (error) return <div className="page"><h1>Study</h1><p className="error" role="alert">Your lessons couldn't be loaded. {error.message}</p></div>;

  /*
   * The word this course would call the level below it. A class has chapters, software has
   * lessons, an exam has sections — saying so once on the course stops the student correcting the
   * same word every time they add one. A course that never said keeps Study Forge's old 'Lesson'.
   */
  const suggestedWord = levelWordFor(data?.courses.find((course) => course.id === courseId)?.kind);
  if (!data) return <p className="page muted">Loading…</p>;

  const { courses, lessons, checkpoints, progress } = data;
  const shownLessons = lessons.filter(lesson => matchesCourseScope(lesson.courseId, scope));
  const visibleIds = new Set(shownLessons.map(lesson => lesson.id));
  const shownCheckpoints = checkpoints.filter(checkpoint => visibleIds.has(checkpoint.lessonId));
  const sampleIds = new Set(lessons.filter(lesson => isSampleLesson(checkpoints.filter(checkpoint => checkpoint.lessonId === lesson.id))).map(lesson => lesson.id));
  const next = recommendNext(shownLessons.filter(lesson => STUDY_FIXTURES || !sampleIds.has(lesson.id)), shownCheckpoints, progress);
  const needsReview = shownCheckpoints.filter(checkpoint => progress.get(checkpoint.id)?.status === 'needs-review');
  const scopedCourse = courses.find(course => course.id === scope);
  const groups = [...courses.map((course) => ({ id: course.id as string | null, name: course.name, color: course.color })), { id: null, name: `No ${schoolWords().course}`, color: 'var(--line)' }]
    .map((group) => ({ ...group, lessons: shownLessons.filter((lesson) => lesson.courseId === group.id) }))
    .filter((group) => group.lessons.length > 0);

  return (
    <div className="page">
      <header className="workspace-page-head">
        <div><span className="workspace-eyebrow">Learn and capture</span><h1>Study</h1>
          <p className="muted" data-tour="study-intro">Turn your own notes or flashcards into a guided lesson. Checks use the material you select, not the internet.</p>
        </div>
      </header>
      {(courses.length > 0 || scope) && <label className="workspace-search">Show study lessons
        <select aria-label="Show study lessons" value={scope} onChange={event => {
          const value = event.target.value;
          setParams(current => {
            const updated = new URLSearchParams(current);
            if (value) updated.set('course', value); else updated.delete('course');
            return updated;
          });
          setCourseId(value === 'none' ? '' : value);
        }}>
          <option value="">All {schoolWords().courses} and unfiled lessons</option>
          {courses.map(course => <option value={course.id} key={course.id}>{course.name}</option>)}
          <option value="none">Unfiled lessons</option>
        </select>
      </label>}
      {scopedCourse && <p><Link className="button quiet back-link" to={`/courses/${encodeURIComponent(scopedCourse.id)}`}>Back to {scopedCourse.name}</Link></p>}
      {scope && shownLessons.length === 0 && <p className="workspace-empty">No saved lessons in this selection yet. Learn from your material or show all lessons.</p>}
      {failure && <p className="error" role="alert">{failure}</p>}

      {next && (
        <section className="next-up" aria-labelledby="study-next" data-testid="next-up">
          <h2 id="study-next">Study next</h2>
          <p><Link to={`/study/checkpoints/${next.checkpoint.id}`}>{next.checkpoint.title}</Link></p>
          <p className="muted">{sampleIds.has(next.lesson.id) ? 'Test fixture: ' : ''}{next.lesson.title}. {next.reason}</p>
        </section>
      )}

      {needsReview.length > 0 && (
        <section aria-labelledby="weak-heading">
          <h2 id="weak-heading">Needs review</h2>
          <ul className="checkpoints">
            {needsReview.map((checkpoint) => (
              <li key={checkpoint.id}>
                <Link to={`/study/checkpoints/${checkpoint.id}`}>{checkpoint.title}</Link>
                <span className="status" data-status="needs-review">{STATUS_LABEL['needs-review']}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <nav className="workspace-tools" aria-label="Study tools">
        <Link className="button primary" to={scopedPath("/study/create?output=learn", scope === 'none' ? '' : scope)}>Create lesson from my materials</Link>
        <Link className="button" to={scopedPath("/study/import", courseId)}>Import a lesson</Link>
        <Link className="button" to="/study/focus">Focus timer</Link>
        <Link className="button" to="/study/reference">Unit and formula sheets</Link>
      </nav>
      {groups.map((group) => {
        const completed = group.lessons.filter((lesson) => countLesson(checkpoints.filter((c) => c.lessonId === lesson.id), progress).completed).length;
        return (
          <section className="study-course" key={group.id ?? 'none'} style={{ '--spine': group.color } as React.CSSProperties}>
            <h2>{group.name}</h2>
            <p className="muted">{completed} of {group.lessons.length} {group.lessons.length === 1 ? 'lesson' : 'lessons'} completed</p>
            {group.lessons.map((lesson) => {
              const count = countLesson(checkpoints.filter((c) => c.lessonId === lesson.id), progress);
              return (
                <div className="lesson-row" key={lesson.id}>
                  <Link to={`/study/lessons/${lesson.id}`}>{lesson.title}</Link>
                  <div className="muted file-meta">{sampleIds.has(lesson.id) ? 'Not from your materials · ' : ''}{count.mastered} of {count.total} {count.total === 1 ? 'checkpoint' : 'checkpoints'} mastered</div>
                </div>
              );
            })}
          </section>
        );
      })}

      <details className="workspace-inline-help" data-tour="new-lesson">
        <summary>Write a lesson manually</summary>
        <form
          className="inline-form"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!title.trim()) return setFailure('Enter a lesson title.');
            setFailure('');
            try {
              const lesson = await createLesson(title, label || suggestedWord, courseId || null);
              navigate(`/study/lessons/${lesson.id}`);
            } catch (problem) {
              setFailure(`The lesson wasn't saved. ${(problem as Error).message}`);
            }
          }}
        >
          <label>Lesson title<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Chapter 1: Cells" /></label>
          <label>Called a
            <select value={label || suggestedWord} onChange={(event) => setLabel(event.target.value)}>
              {/*
                Every word a course kind can suggest is in this list. A suggestion missing from it
                would leave the box looking empty, which is worse than having too many choices.
              */}
              {['Lesson', 'Chapter', 'Module', 'Unit', 'Section', 'Topic'].map((word) => <option key={word}>{word}</option>)}
            </select>
          </label>
          <label>{schoolWords().Course}
            <select value={courseId} onChange={(event) => setCourseId(event.target.value)}>
              <option value="">No {schoolWords().course}</option>
              {courses.filter((course) => course.status !== 'trashed').map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
            </select>
          </label>
          <button className="button" type="submit">Create lesson</button>
        </form>
      </details>

      {STUDY_FIXTURES && example && <section aria-labelledby="try-sample">
        <h2 id="try-sample">Optional Study Forge example</h2>
        <p>This accounting example comes from Study Forge, not your calendar, classes, or notes. Adding it saves a separate sample course and lesson.</p>
        <div className="session-actions" data-tour="sample-lesson">
          {sampleIds.size > 0
            ? <Link className="button" to={`/study/lessons/${[...sampleIds][0]}`}>Open the example</Link>
            : <button className="button" disabled={sampleBusy} onClick={async () => {
              if (!STUDY_FIXTURES || addingSample.current) return;
              addingSample.current = true;
              setSampleBusy(true);
              setFailure('');
              try {
                const { addSampleLesson } = await import('../../data/sampleLesson');
                const lesson = await addSampleLesson();
                navigate(`/study/lessons/${lesson.id}`);
              } catch (problem) {
                setFailure(`The sample lesson wasn't added. ${(problem as Error).message}`);
              } finally {
                addingSample.current = false;
                setSampleBusy(false);
              }
            }}>Add example lesson</button>}
        </div>
      </section>}

    </div>
  );
}
