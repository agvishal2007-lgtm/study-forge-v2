import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { finishLesson, getAcademyProgress, saveLessonStage } from '../../data/academyProgress';
import { ActivityView, MockApp } from './Activities';
import { lessonById, MODULES } from './lessons';
import { useSchool } from '../../data/schoolLevel';
import { academyModulesFor } from './levelLessons';

/**
 * One Academy lesson, in short parts: what it is, where it lives, your turn, then what happened.
 * The lesson counts as finished only once the activity is done. Opening it, or pressing Next, never does.
 */
export function LessonPage() {
  const { id = '' } = useParams();
  return <LessonSession key={id} id={id} />;
}

function LessonSession({ id }: { id: string }) {
  const navigate = useNavigate();
  const lesson = lessonById(id);
  const available = academyModulesFor(useSchool().level).flatMap(module => module.lessons);
  type Part = 'intro' | 'demo' | 'try' | 'done';
  const parts: Part[] = lesson ? ['intro', ...(lesson.demo ? ['demo' as const] : []), 'try', 'done'] : [];
  const [stage, setStage] = useState(0);
  const [ready, setReady] = useState(false);
  const [activityDone, setActivityDone] = useState(false);
  const [finishedBefore, setFinishedBefore] = useState(false);
  const [completion, setCompletion] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const saving = useRef(false);
  const progressGeneration = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  // Once the student moves on, a late-arriving saved position must not pull them back.
  const moved = useRef(false);

  // Pick up where the student stopped, but never past the activity: it has to be done again to see the result.
  useEffect(() => {
    let active = true;
    void getAcademyProgress().then((all) => {
      if (!active || !lesson) return;
      const saved = all[lesson.id];
      setFinishedBefore(Boolean(saved?.done));
      // A finished lesson opens at the start, ready to do again; an unfinished one where it was left.
      if (!moved.current) setStage(saved?.done ? 0 : Math.min(saved?.stage ?? 0, parts.indexOf('try')));
      setReady(true);
    }).catch(() => { if (active) setReady(true); });
    return () => { active = false; progressGeneration.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => { if (ready) heading.current?.focus(); }, [stage, ready]);

  if (!lesson) return <div className="page"><h1>Lesson not found</h1><Link className="button quiet back-link" to="/help">Back to the Academy</Link></div>;
  if (!ready) return <div className="page academy-lesson"><h1>{lesson.title}</h1><p role="status">Loading lesson…</p></div>;
  const saveCompletion = () => {
    if (saving.current || completion === 'saved') return;
    saving.current = true;
    setCompletion('saving');
    const generation = progressGeneration.current;
    void finishLesson(lesson.id).then(
      () => { if (generation === progressGeneration.current) { saving.current = false; setCompletion('saved'); } },
      () => { if (generation === progressGeneration.current) { saving.current = false; setCompletion('error'); } },
    );
  };
  const module = MODULES.find((item) => item.lessons.some((other) => other.id === lesson.id))!;
  const part = parts[stage];
  const go = (next: number) => { moved.current = true; setStage(next); void saveLessonStage(lesson.id, next).catch(() => { /* Optional resume position; completion is tracked separately. */ }); };
  const index = available.findIndex((other) => other.id === lesson.id);
  const following = index >= 0 ? available[index + 1] : undefined;
  const titles = { intro: 'What it is', demo: 'Where it is', try: 'Your turn', done: 'Done' } as const;

  return (
    <div className="page academy-lesson" data-testid="academy-lesson">
      <p className="small"><Link to="/help">Academy</Link> › {module.title}</p>
      <h1>{lesson.title}</h1>
      <ol className="lesson-parts" aria-label="Parts of this lesson">
        {parts.map((name, number) => (
          <li key={name} className={number === stage ? 'current' : number < stage ? 'past' : ''} aria-current={number === stage ? 'step' : undefined}>{titles[name]}</li>
        ))}
      </ol>
      <section className="lesson-card" aria-labelledby="lesson-part">
        <h2 id="lesson-part" ref={heading} tabIndex={-1}>{titles[part]}</h2>
        {part === 'intro' && (
          <>
            <p className="lesson-lead">{lesson.intro}</p>
            {finishedBefore && <p className="muted small">You finished this lesson before. Do it again any time.</p>}
            <button className="button primary" type="button" onClick={() => go(stage + 1)}>{lesson.demo ? 'Show me where' : 'Try it'}</button>
          </>
        )}
        {part === 'demo' && lesson.demo && (
          <>
            <p>{lesson.demo.caption}</p>
            <MockApp screen={lesson.demo.screen} highlight={lesson.demo.highlight} />
            <button className="button primary" type="button" onClick={() => go(stage + 1)}>Now you try</button>
          </>
        )}
        {part === 'try' && (
          <>
            <p className="muted small">This is a practice copy. Nothing here changes your real work.</p>
            <ActivityView activity={lesson.activity} onDone={() => { if (!activityDone) { setActivityDone(true); saveCompletion(); } }} />
            <div className="session-actions">
              {completion === 'error' && <p role="alert">Your activity is complete, but the progress couldn’t be saved. Try saving again.</p>}
              {completion === 'error' ? <button className="button primary" type="button" onClick={saveCompletion}>Retry saving progress</button> :
                <button className="button primary" type="button" disabled={!activityDone || completion !== 'saved'} onClick={() => go(stage + 1)}>
                  {!activityDone ? 'Finish the activity to continue' : completion === 'saved' ? 'Finish lesson' : 'Saving progress…'}
                </button>}
            </div>
          </>
        )}
        {part === 'done' && (
          <>
            <p className="academy-feedback good" data-testid="lesson-done">✓ Lesson finished.</p>
            <p>{lesson.feedback}</p>
            {lesson.tip && <p className="lesson-tip" data-testid="lesson-tip"><b>Good to know:</b> {lesson.tip}</p>}
            <div className="session-actions">
              {following && <button className="button primary" type="button" onClick={() => navigate(`/help/lessons/${following.id}`)}>Next lesson: {following.title}</button>}
              <button className="button" type="button" onClick={() => { setActivityDone(false); setCompletion('idle'); go(0); }}>Do it again</button>
              <Link className="button" to="/help">All lessons</Link>
            </div>
          </>
        )}
      </section>
      <div className="session-actions lesson-nav">
        {stage > 0 && part !== 'done' && <button className="text-button" type="button" onClick={() => go(stage - 1)}>Back</button>}
      </div>
    </div>
  );
}
