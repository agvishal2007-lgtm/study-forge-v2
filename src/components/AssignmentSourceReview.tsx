import { useEffect, useId, useRef, useState } from 'react';
import { draftAssignment, MAX_ASSIGNMENT_TEXT } from '../data/assignmentImportRules';
import { readPublicAssignment } from '../data/publicAssignment';

const keyFor = (line: string) => line.trim().replace(/\s+/g, ' ');
const rows = (text: string) => [...new Set(text.split('\n').map(keyFor).filter(Boolean))];
const MAX_PREVIEW_LINES = 30;

function linesCompared(current: string, fresh: string) {
  const before = rows(current);
  const after = rows(fresh);
  const beforeKeys = new Set(before);
  const afterKeys = new Set(after);
  return {
    added: after.filter(line => !beforeKeys.has(line)),
    old: before.filter(line => !afterKeys.has(line)),
  };
}
function ChangeLines({ title, lines, empty }: { title: string; lines: string[]; empty: string }) {
  return <div>
    <h4>{title}</h4>
    {lines.length ? <ul className="plain-list source-review-lines">{lines.slice(0, MAX_PREVIEW_LINES).map(line => <li key={line}>{line}</li>)}</ul>
      : <p className="muted small">{empty}</p>}
    {lines.length > MAX_PREVIEW_LINES && <p className="muted small">Showing {MAX_PREVIEW_LINES} of {lines.length}. Read the full text before making changes.</p>}
  </div>;
}

/** A side-by-side review only. Apply fills the existing date input; the student still saves the assignment. */
export function AssignmentSourceReview({ source, details, dueDate, onUseDate }: {
  source: string | null; details: string; dueDate: string; onUseDate: (value: string) => void;
}) {
  const heading = useId();
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<ReturnType<typeof draftAssignment> | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, []);
  const atLimit = text.length >= MAX_ASSIGNMENT_TEXT;
  const current = draftAssignment(details.split('\n').filter(line => !/^Source:\s+https:\/\//i.test(line.trim())).join('\n'));
  const difference = preview ? linesCompared(current.instructions, preview.instructions) : null;
  const rubricDifference = preview ? linesCompared(current.rubric, preview.rubric) : null;

  async function read() {
    if (!source || pending.current || text.trim()) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage('');
    const timer = window.setTimeout(() => controller.abort(), 9000);
    try {
      const result = await readPublicAssignment(source, controller.signal);
      if (pending.current !== controller) return;
      setText(result);
      setPreview(null);
      setMessage(result.trim() ? 'Page text is ready. Check that it is the current assignment before comparing.' : 'No readable assignment text was found. Paste it instead.');
    } catch (error) {
      if (pending.current === controller) setMessage(controller.signal.aborted
        ? 'The page took too long. Paste the updated instructions instead.'
        : error instanceof Error ? error.message : 'Couldn’t read this page. Paste the updated instructions instead.');
    } finally {
      window.clearTimeout(timer);
      if (pending.current === controller) { pending.current = null; setBusy(false); }
    }
  }

  return <details className="bulk-paste source-review" data-testid="assignment-source-review" aria-labelledby={heading}>
    <summary id={heading}>Check for changes to instructions</summary>
    <p className="muted small">Compare a new copy of your instructor’s directions with the details above. For Canvas or another signed-in site, copy the text yourself. This does not watch a page or edit your assignment.</p>
    {source && <button type="button" className="button quiet" disabled={busy || !!text.trim()} onClick={() => void read()}>
      {busy ? 'Reading…' : 'Read saved public link'}
    </button>}
    <label>Updated assignment instructions
      <textarea rows={5} value={text} disabled={busy} onChange={event => {
        setText(event.target.value); setPreview(null); setMessage('');
      }} />
    </label>
    <div className="assignment-import-actions"><button type="button" className="button" disabled={busy || !text.trim() || text.length > MAX_ASSIGNMENT_TEXT} onClick={() => {
      setPreview(draftAssignment(text)); setMessage('Comparison ready. Confirm changes against your instructor’s source.');
    }}>Compare with my assignment</button></div>
    {text.length > MAX_ASSIGNMENT_TEXT && <p className="error" role="alert">This exceeds 24,000 characters. Compare one section at a time. Nothing was cut or saved.</p>}
    {atLimit && text.length === MAX_ASSIGNMENT_TEXT && <p className="muted small">This may be only part of the page. Verify the full source; the date shortcut is off.</p>}
    {message && <p role="status">{message}</p>}
    {preview && difference && rubricDifference && <section aria-label="Assignment changes">
      <h3>Deadline</h3>
      <p>Current date: {dueDate || 'None entered'}</p>
      {preview.dateNeedsReview
        ? <p>No date suggested: the newer text has incomplete or conflicting date information.</p>
        : preview.dueDate
          ? <p>Date in the newer text: {preview.dueDate}. {preview.dueDate === dueDate ? 'Matches the current date.' : 'Different from the current date.'}</p>
          : <p>No clear date was found. The current date stays as it is.</p>}
      {!atLimit && preview.dueDate && preview.dueDate !== dueDate && <button className="button quiet" type="button" onClick={() => {
        onUseDate(preview.dueDate);
        setMessage('Date entered in the form. Check the due time and use Save item to keep it.');
      }}>Use this date in the form</button>}
      <h3>Instructions</h3>
      <ChangeLines title="In the newer text" lines={difference.added} empty="No new lines found in the text reviewed." />
      <ChangeLines title="Only in your existing details" lines={difference.old} empty="No existing lines were missing from the text reviewed." />
      {(rubricDifference.added.length > 0 || rubricDifference.old.length > 0) && <p className="muted small">Grading text also differs. Review the instructor’s original and update the saved rubric separately if needed.</p>}
      {details.length > MAX_ASSIGNMENT_TEXT && <p className="muted small">Only the start of the current details could be compared.</p>}
      <p className="muted small">Existing details may include your own notes. No instructions, attachments, rubrics, dates, or grades are changed by comparing.</p>
    </section>}
  </details>;
}
