import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { saveNote } from '../data/notes';
import { REVIEW_NOTE_MAX_BODY, reviewBody, reviewEntries, reviewLabel } from '../data/practiceReviewNote';
import type { Course, PracticeAttempt, PracticeQuestion, PracticeSet } from '../data/types';
import { NoteView } from './NoteView';

export function PracticeReviewNote({ attempts, questions, sets, courses }: {
  attempts: readonly PracticeAttempt[];
  questions: ReadonlyMap<string, PracticeQuestion>;
  sets: ReadonlyMap<string, PracticeSet>;
  courses: ReadonlyMap<string, Course>;
}) {
  const { rows, unavailable } = reviewEntries(attempts, questions, sets);
  const [open, setOpen] = useState(false);
  const [course, setCourse] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [savedId, setSavedId] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  if (!rows.length && !unavailable) return null;
  const courseOf = (set: PracticeSet) => set.courseId && courses.has(set.courseId) ? set.courseId : '';
  const courseIds = [...new Set(rows.map(({ set }) => courseOf(set)))];
  const inCourse = rows.filter(({ set }) => courseOf(set) === course);
  const picked = inCourse.filter(({ attempt }) => selected.has(attempt.id));
  const body = open && !savedId ? reviewBody(picked) : '';
  const tooLong = body.length > REVIEW_NOTE_MAX_BODY;
  const oneSet = picked.length > 0 && picked.every(({ set }) => set.id === picked[0].set.id) ? picked[0].set : null;
  const courseName = courses.get(course)?.name;
  const title = oneSet ? `${oneSet.name} review` : courseName ? `${courseName} practice review` : 'Practice review';
  const pickCourse = (id: string) => {
    setCourse(id);
    setSelected(new Set(rows.filter(({ set, attempt }) => courseOf(set) === id && attempt.result !== 'correct').map(({ attempt }) => attempt.id)));
    setError('');
  };
  const save = async () => {
    if (!body || tooLong || busy.current) return;
    busy.current = true;
    setSaving(true);
    setError('');
    try {
      const id = crypto.randomUUID();
      const source = oneSet ? `Study Forge practice: ${oneSet.id}\n\n` : '';
      await saveNote({ id, title, body: source + body, courseId: course || null, topicId: course ? oneSet?.topicId ?? null : null, materialId: null }, null);
      setSavedId(id);
    } catch {
      setError('This note could not be saved. Your practice results have not changed. Try again.');
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  return (
    <section aria-label="Practice review note" data-testid="practice-review-note">
      {unavailable > 0 && <p className="muted small">Some review questions were edited, removed, or lack a saved answer key, so they aren’t included.</p>}
      {!open && rows.length > 0 && (
        <button type="button" className="button" onClick={() => { pickCourse(courseIds[0]); setOpen(true); }}>Make a review note</button>
      )}
      {savedId && (
        <p role="status">Review note saved. <Link to={`/notes/${savedId}`}>Open review note</Link></p>
      )}
      {open && !savedId && (
        <div>
          <h2>Preview review note</h2>
          <p>Choose missed or shaky questions to include. Your results won’t change.</p>
          {courseIds.length > 1 && (
            <label>File review note under
              <select disabled={saving} value={course} onChange={(event) => pickCourse(event.target.value)}>
                {courseIds.map((id) => <option key={id} value={id}>{courses.get(id)?.name ?? 'No class'}</option>)}
              </select>
            </label>
          )}
          {courseIds.length === 1 && courseName && <p className="muted small">Files under {courseName}.</p>}
          <fieldset disabled={saving}>
            <legend>Include these questions</legend>
            {inCourse.map(({ attempt, question }) => (
              <label key={attempt.id} className="check-label">
                <input type="checkbox" checked={selected.has(attempt.id)} onChange={(event) => {
                  const next = new Set(selected);
                  if (event.target.checked) next.add(attempt.id); else next.delete(attempt.id);
                  setSelected(next);
                }} />
                <span className="card-text">{reviewLabel(attempt)}: {question.prompt}</span>
              </label>
            ))}
          </fieldset>
          {body && !tooLong && (
            <div className="notice" data-testid="practice-review-preview">
              <strong>{title}</strong>
              <NoteView body={body} />
            </div>
          )}
          {tooLong && <p role="alert">This is too much for one note. Choose fewer questions.</p>}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="session-actions">
            <button type="button" className="button primary" disabled={saving || !body || tooLong} onClick={() => void save()}>{saving ? 'Saving…' : 'Save review note'}</button>
            <button type="button" className="button" disabled={saving} onClick={() => setOpen(false)}>Cancel preview</button>
          </div>
        </div>
      )}
    </section>
  );
}
