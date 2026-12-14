import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { DraftWritingHelper } from '../components/DraftWritingHelper';
import { locateDraftText } from '../components/locateDraftText';
import { getNote, noteLabel } from '../data/notes';
import { plainNote } from '../data/noteFormat';
import { listPlannerItems } from '../data/planner';
import { listAllCourses } from '../data/store';
import { cleanPlannerRubrics } from '../data/types';
import { useLive } from '../data/useLive';
import { checkRubricDraft, MAX_RUBRIC_DRAFT, rubricPointRange, type RubricReviewRow } from '../data/rubricDraftReview';
import './RubricDraftReviewPage.css';

const PAGE_SIZE = 25;
const labels = { found: 'Text check matched', revise: 'Recheck this', manual: 'Needs your judgment' };

export function RubricDraftReviewPage() {
  const [params, setParams] = useSearchParams();
  const { data, error } = useLive(async () => {
    const [items, courses] = await Promise.all([listPlannerItems(), listAllCourses()]);
    return {
      options: items.filter(item => item.type === 'Assignment').map(item => ({ item, rubrics: cleanPlannerRubrics(item.rubrics) }))
        .filter(option => option.rubrics.length).sort((a, b) => a.item.title.localeCompare(b.item.title)),
      names: new Map(courses.map(course => [course.id, course.name])),
    };
  }, []);
  const picked = data?.options.find(option => option.item.id === params.get('assignment'));
  const rubric = picked?.rubrics.find(candidate => candidate.id === params.get('rubric')) ??
    (!params.get('rubric') && picked?.rubrics.length === 1 ? picked.rubrics[0] : undefined);
  const key = rubric ? JSON.stringify([picked?.item.id, rubric.id, rubric.updatedAt, rubric.text]) : '';
  const [draft, setDraft] = useState('');
  const editor = useRef<HTMLTextAreaElement>(null);
  const [draftRevision, setDraftRevision] = useState(0);
  const [outcome, setOutcome] = useState<{ key: string; rows: RubricReviewRow[] } | null>(null);
  const [checked, setChecked] = useState(false);
  const [problem, setProblem] = useState('');
  const [reviewed, setReviewed] = useState<Set<number>>(() => new Set());
  const [values, setValues] = useState<Record<number, string>>({});
  const [activePage, setActivePage] = useState(0);
  const rows = outcome?.key === key ? outcome.rows : null;
  const range = rows ? rubricPointRange(rows, values) : null;
  const hasPoints = !!rows?.length && rows.every(row => row.points !== null);
  const excess = draft.length > MAX_RUBRIC_DRAFT;

  const invalidate = () => { setOutcome(null); setReviewed(new Set()); setValues({}); setActivePage(0); setProblem(''); setChecked(false); };
  // Opened from a note: its text is already here. The note itself is never changed.
  const noteId = params.get('note') ?? '';
  const { data: note } = useLive(() => (noteId ? getNote(noteId) : Promise.resolve(undefined)), [noteId]);
  const filled = useRef('');
  useEffect(() => {
    if (!note || filled.current === note.id) return;
    filled.current = note.id;
    setDraft(plainNote(note.body));
  }, [note]);
  const changeDraft = (value: string) => { setDraft(value); setDraftRevision(before => before + 1); invalidate(); };
  const choose = (assignmentId: string, rubricId?: string) => {
    invalidate();
    setParams(new URLSearchParams({ ...(noteId ? { note: noteId } : {}), ...(assignmentId ? { assignment: assignmentId } : {}), ...(rubricId ? { rubric: rubricId } : {}) }), { replace: true });
  };

  return <div className="page rubric-draft-page">
    <Link className="button quiet back-link" to={note ? `/notes/${encodeURIComponent(note.id)}` : picked ? `/planner/${encodeURIComponent(picked.item.id)}` : '/planner'}>{note ? 'Back to note' : picked ? 'Back to assignment' : 'Back to Planner'}</Link>
    <h1>Check my writing</h1>
    <p>Get suggestions on grammar, flow and evidence. Pick a saved rubric too if you have one. This stays in this tab and never edits the original, uploads your draft, or saves a grade.</p>
    {note && <p className="muted">Checking “{noteLabel(note)}”. <Link to={`/notes/${encodeURIComponent(note.id)}/writing-tools`}>Track its claims, sources and revisions</Link></p>}
    {error && <p className="error" role="alert">Couldn’t load saved assignments. Reopen this page to try again.</p>}
    {!data && !error && <p role="status">Loading saved rubrics…</p>}
    {data && data.options.length === 0 && <p className="notice">To check a rubric, save it with an assignment in <Link to="/planner">Planner</Link> first. Writing suggestions work without one.</p>}
    {(data || error) && <>
      {!!data?.options.length && params.has('assignment') && !picked && <p className="notice">That assignment or its saved rubric is unavailable. Choose another assignment.</p>}
      {picked && params.has('rubric') && !rubric && <p className="notice">That rubric is no longer saved. Choose another rubric.</p>}
      <form className="card-form rubric-draft-form" onSubmit={event => {
        event.preventDefault();
        if (!draft.trim() || excess) return;
        invalidate();
        setChecked(true);
        if (!rubric) return;
        try { setOutcome({ key, rows: checkRubricDraft(rubric.text, draft) }); }
        catch (error) { setProblem((error as Error).message); }
      }}>
        {!!data?.options.length && <>
        <label>Assignment (optional)
          <select aria-label="Assignment" value={picked?.item.id ?? ''} onChange={event => choose(event.target.value)}>
            <option value="">Choose an assignment with a rubric</option>
            {data.options.map(({ item }) => <option key={item.id} value={item.id}>{item.title}{item.courseId && data.names.has(item.courseId) ? ` · ${data.names.get(item.courseId)}` : ''}{item.dueDate ? ` · ${item.dueDate}` : ''}</option>)}
          </select>
        </label>
        <label>Saved rubric
          <select aria-label="Saved rubric" value={rubric?.id ?? ''} onChange={event => choose(picked?.item.id ?? '', event.target.value)} disabled={!picked}>
            <option value="">Choose a rubric</option>
            {picked?.rubrics.map(option => <option key={option.id} value={option.id}>{option.title}</option>)}
          </select>
        </label>
        {rubric && <details><summary>Read the saved rubric</summary><pre className="rubric-review-original">{rubric.text}</pre></details>}
        </>}
        <label>Paste your draft
          <textarea ref={editor} rows={10} autoComplete="off" spellCheck={false} value={draft} onChange={event => changeDraft(event.target.value)} aria-describedby="rubric-check-limits" />
        </label>
        <p className="muted small" id="rubric-check-limits">Checks plain text up to 100,000 characters. The rubric check can find exact wording and check simple word limits, but writing quality, formatting, source accuracy, and figures still need your judgment.</p>
        {excess && <p role="alert">This draft is over 100,000 characters. Review it in sections; no text was cut.</p>}
        {problem && <p className="error" role="alert">{problem}</p>}
        <div className="session-actions">
          <button className="button primary" type="submit" disabled={!draft.trim() || excess}>Check my writing</button>
          {draft && <button className="button" type="button" onClick={() => changeDraft('')}>Clear draft</button>}
        </div>
      </form>
      {checked && <DraftWritingHelper key={draftRevision} draft={draft} onLocate={(start, end) => {
        if (editor.current) locateDraftText(editor.current, start, end);
      }} />}
    </>}
    {rows && <section aria-labelledby="rubric-review-heading" className="rubric-review-results">
      <h2 id="rubric-review-heading">Against your rubric</h2>
      <p role="status">{rows.length} rubric {rows.length === 1 ? 'line' : 'lines'} reviewed. {rows.filter(row => row.state === 'found').length} text checks matched; {rows.filter(row => row.state === 'revise').length} to recheck; {rows.filter(row => row.state === 'manual').length} need your judgment. You reviewed {rows.filter(row => reviewed.has(row.line)).length} of {rows.length}.</p>
      <p className="muted small">Every nonblank rubric line is shown as written. Headers and scoring descriptions may appear alongside requirements. A match does not mean a criterion is satisfied.</p>
      {hasPoints && <p className="notice" role="status">{range?.scored
        ? `Your self-check: ${range.low === range.high ? range.low : range.low + '–' + range.high} of ${range.total} points. Unscored rows are included as a range. This isn’t a predicted grade.`
        : range ? 'You can enter your own points for an optional self-check. Study Forge does not award points.' : 'Enter points between zero and each stated maximum.'}</p>}
      <ol className="rubric-review-items" start={activePage * PAGE_SIZE + 1}>
        {rows.slice(activePage * PAGE_SIZE, (activePage + 1) * PAGE_SIZE).map(row => <li key={row.line} className="rubric-review-row">
          <div className="rubric-review-row-head"><strong>Rubric line {row.line}</strong><span data-rubric-result={row.state}>{labels[row.state]}</span></div>
          <p className="rubric-review-wording">{row.original}</p>
          <p>{row.evidence}</p>
          <p className="muted small"><strong>Next:</strong> {row.next}</p>
          <label className="rubric-manual-check"><input type="checkbox"
            aria-label={`Mark rubric line ${row.line} reviewed`} checked={reviewed.has(row.line)}
            onChange={event => {
              const checked = event.target.checked;
              setReviewed(before => {
                const next = new Set(before);
                if (checked) next.add(row.line); else next.delete(row.line);
                return next;
              });
            }} /> I reviewed this line</label>
          {hasPoints && <label>Your points for rubric line {row.line} (max {row.points})
            <input type="number" min="0" max={row.points ?? undefined} step=".01" value={values[row.line] ?? ''}
              onChange={event => setValues({ ...values, [row.line]: event.target.value })} />
          </label>}
        </li>)}
      </ol>
      {rows.length > PAGE_SIZE && <div className="row-actions" role="group" aria-label="Rubric results pages">
        <button className="button" onClick={() => setActivePage(activePage - 1)} disabled={activePage === 0}>Previous results</button>
        <span aria-live="polite">Page {activePage + 1} of {Math.ceil(rows.length / PAGE_SIZE)}</span>
        <button className="button" onClick={() => setActivePage(activePage + 1)} disabled={(activePage + 1) * PAGE_SIZE >= rows.length}>Next results</button>
      </div>}
    </section>}
  </div>;
}
