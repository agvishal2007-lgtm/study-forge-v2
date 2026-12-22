import { schoolWords } from '../../data/schoolLevel';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { MissedToCards } from '../../components/MissedToCards';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useStillHere } from '../../components/useStillHere';
import { deleteCheckpoint, deleteLesson, getLesson, listCheckpoints, listLessons, listProgress, restartCheckpoint, saveLesson } from '../../data/guided';
import { countLesson, evaluateMastery, everMasteredAt, missingContent, howLongAgo, restartCount, reviewWords, STATUS_LABEL, whereYouLeftOff } from '../../data/mastery';
import { isSampleLesson } from '../../data/legacySampleLesson';
import { listAllCourses } from '../../data/store';
import type { Checkpoint, CheckpointProgress } from '../../data/types';
import { useLive } from '../../data/useLive';

/**
 * What earlier attempts at this checkpoint showed, in one line.
 *
 * A date is given when there is one to give, because "mastered on 12 September" is the thing a
 * student would be sorry to lose, and it is why a restart keeps the record rather than clearing it.
 */
function earlier(record: CheckpointProgress): string {
  const times = restartCount(record);
  if (times === 0) return '';
  const was = everMasteredAt(record);
  const day = (at: number) => new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const starts = times === 1 ? 'Started over once' : `Started over ${times} times`;
  return was && was !== record.masteredAt ? `${starts} · mastered ${day(was)}` : starts;
}

export function LessonPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const stillHere = useStillHere();
  const [confirm, setConfirm] = useState<{ kind: 'lesson' } | { kind: 'checkpoint' | 'reset'; checkpoint: Checkpoint } | null>(null);
  const [failure, setFailure] = useState('');
  const { data, error } = useLive(async () => {
    const [lesson, all, progress, lessons, courses] = await Promise.all([getLesson(id), listCheckpoints(), listProgress(), listLessons(), listAllCourses()]);
    return { lesson, checkpoints: all.filter((c) => c.lessonId === id), all, progress, lessons, courses };
  }, [id]);
  if (error) return <div className="page"><p className="error" role="alert">This lesson couldn't be loaded. {error.message}</p></div>;
  if (!data) return <p className="page muted">Loading…</p>;
  const { lesson, checkpoints, progress, courses } = data;
  if (!lesson) return <div className="page"><h1>This lesson doesn't exist</h1><Link className="button" to="/study">Go to Study</Link></div>;

  const count = countLesson(checkpoints, progress);
  const attempt = async (work: () => Promise<void>) => {
    setConfirm(null);
    setFailure('');
    try {
      await work();
    } catch (problem) {
      setFailure(`That didn't work. ${(problem as Error).message}`);
    }
  };

  return (
    <div className="page">
      <header className="course-head">
        <div>
          <h1>{lesson.title}</h1>
          {isSampleLesson(checkpoints) && <p className="muted">This lesson was not generated from your class materials.</p>}
          <p className="muted" data-testid="lesson-count">{count.mastered} of {count.total} {count.total === 1 ? 'checkpoint' : 'checkpoints'} mastered{count.completed ? '. Lesson completed.' : ''}</p>
        </div>
      </header>
      {failure && <p className="error" role="alert">{failure}</p>}
      <div className="filing">
        <label>{schoolWords().Course}
          <select value={lesson.courseId ?? ''} onChange={(event) => void attempt(() => saveLesson({ ...lesson, courseId: event.target.value || null }))}>
            <option value="">No {schoolWords().course}</option>
            {courses.filter((course) => course.status !== 'trashed').map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
          </select>
        </label>
      </div>

      <section aria-labelledby="checkpoints-heading">
        <h2 id="checkpoints-heading">Checkpoints</h2>
        {checkpoints.length === 0 && <p className="muted">Add a checkpoint: one small idea to teach and practice.</p>}
        <ul className="checkpoints">
          {checkpoints.map((checkpoint) => {
            const record = progress.get(checkpoint.id);
            const status = record?.status ?? 'not-started';
            const missing = missingContent(checkpoint);
            const evidence = record ? evaluateMastery(checkpoint, record) : null;
            const wrong = record ? record.answers.filter((answer) => !answer.correct).length : 0;
            return (
              <li key={checkpoint.id}>
                <div>
                  <Link to={`/study/checkpoints/${checkpoint.id}`}>{checkpoint.title}</Link>
                  <div className="muted file-meta">
                    {missing.length > 0 ? `Still needs ${missing.join(', ')}` : evidence && record && record.answers.length > 0
                      ? `${record.answers.length} answered, ${record.answers.length - wrong} right, ${wrong} wrong`
                      : `${checkpoint.questions.length} practice ${checkpoint.questions.length === 1 ? 'question' : 'questions'}`}
                  </div>
                  {/*
                    Said out loud, because it is the whole point of keeping it: starting a
                    checkpoint over no longer costs the student what they already showed.
                  */}
                  {/*
                    Where they left off, said out loud. Study Forge always kept the place and
                    brought them back to it; it just never told them it had, so a checkpoint in the
                    middle looked exactly like one never opened.
                  */}
                  {record && whereYouLeftOff(checkpoint, record) && (
                    <div className="muted small" data-testid={`left-off-${checkpoint.id}`}>
                      {whereYouLeftOff(checkpoint, record)}
                      {howLongAgo(record.lastStudiedAt, Date.now()) ? ` · ${howLongAgo(record.lastStudiedAt, Date.now())}` : ''}
                    </div>
                  )}
                  {record && (earlier(record) || reviewWords(record)) && (
                    <div className="muted small" data-testid={`earlier-${checkpoint.id}`}>
                      {[earlier(record), reviewWords(record)].filter(Boolean).join(' · ')}
                    </div>
                  )}
                </div>
                <div className="row-actions">
                  <span className="status" data-status={status}>{STATUS_LABEL[status]}</span>
                  <Link className="text-button" to={`/study/lessons/${lesson.id}/checkpoints/${checkpoint.id}/edit`} aria-label={`Edit ${checkpoint.title}`}>Edit</Link>
                  {/*
                    Review and start over are different things, and offering only the second was the
                    gap: a student wanting a refresher before an exam had to give up the record of
                    having mastered it to get one.
                  */}
                  {status === 'mastered' && checkpoint.questions.length > 0 && (
                    <Link className="text-button" to={`/study/checkpoints/${checkpoint.id}/review`} aria-label={`Review ${checkpoint.title}`}>Review</Link>
                  )}
                  {record && <button className="text-button" onClick={() => setConfirm({ kind: 'reset', checkpoint })} aria-label={`Start ${checkpoint.title} over`}>Start over</button>}
                  <button className="text-button danger-text" onClick={() => setConfirm({ kind: 'checkpoint', checkpoint })} aria-label={`Delete ${checkpoint.title}`}>Delete</button>
                </div>
              </li>
            );
          })}
        </ul>
        {/* Every question ever answered wrong here, so it can be practiced again on later days. */}
        <MissedToCards name={lesson.title} courseId={lesson.courseId || null} missed={checkpoints.flatMap((checkpoint) => checkpoint.questions
          .filter((question) => progress.get(checkpoint.id)?.answers.some((answer) => answer.questionId === question.id && !answer.correct))
          .map((question) => ({ prompt: question.prompt, explanation: question.explanation,
            answer: question.options.length > 0 ? question.options[question.correctOption ?? -1] ?? '' : question.modelAnswer || question.accepted[0] || '' })))} />
        <div className="session-actions">
          <button className="button primary" onClick={() => navigate(`/study/lessons/${lesson.id}/checkpoints/${crypto.randomUUID()}/edit`)}>Add checkpoint</button>
          <Link className="button quiet back-link" to="/study">Back to Study</Link>
        </div>
      </section>
      <div className="page-end-actions"><button className="text-button danger-text" onClick={() => setConfirm({ kind: 'lesson' })}>Delete lesson</button></div>

      {confirm?.kind === 'lesson' && (
        <ConfirmDialog
          title={`Delete ${lesson.title}?`}
          confirmLabel="Delete lesson"
          onCancel={() => setConfirm(null)}
          onConfirm={() => void attempt(async () => { await deleteLesson(lesson.id); if (stillHere.current) navigate('/study', { replace: true }); })}
        >
          <p>The lesson, its checkpoints and your progress in them go to Trash together. You can restore them from there. Your files and notes aren't affected.</p>
        </ConfirmDialog>
      )}
      {confirm?.kind === 'checkpoint' && (
        <ConfirmDialog
          title={`Delete ${confirm.checkpoint.title}?`}
          confirmLabel="Delete checkpoint"
          onCancel={() => setConfirm(null)}
          onConfirm={() => void attempt(() => deleteCheckpoint(confirm.checkpoint.id))}
        >
          <p>This permanently removes the checkpoint and your progress in it.</p>
        </ConfirmDialog>
      )}
      {confirm?.kind === 'reset' && (
        <ConfirmDialog
          title={`Start ${confirm.checkpoint.title} over?`}
          confirmLabel="Start it over"
          onCancel={() => setConfirm(null)}
          onConfirm={() => void attempt(() => restartCheckpoint(confirm.checkpoint.id))}
        >
          <p>You'll start this checkpoint fresh: no answers carried over, and mastery to be shown again rather than assumed.</p>
          <p>What you did before is kept. If you mastered this already, it still says so, with the date — starting over doesn't take that away. The lesson, its questions and everything else stay as they are.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
