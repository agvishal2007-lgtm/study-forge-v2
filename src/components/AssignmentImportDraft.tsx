import { useEffect, useRef, useState, type ReactNode } from 'react';
import { assignmentSource, draftAssignment, MAX_ASSIGNMENT_TEXT, type AssignmentDraft } from '../data/assignmentImportRules';
import { readPublicAssignment } from '../data/publicAssignment';

export function AssignmentImportDraft({ onPreview, cancel }: { onPreview: (draft: AssignmentDraft) => void; cancel: ReactNode }) {
  const [source, setSource] = useState('');
  const [text, setText] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const hasSourceError = Boolean(source.trim()) && !assignmentSource(source);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, []);

  const read = async () => {
    const controller = new AbortController();
    pending.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 9000);
    setBusy(true);
    setMessage('');
    try {
      const result = await readPublicAssignment(source, controller.signal);
      if (pending.current !== controller) return;
      if (!result.trim()) {
        setMessage('No assignment text was found. Paste the instructions below.');
        return;
      }
      setText(result);
      setMessage('Page text is ready. Remove anything unrelated, then preview the assignment.');
    } catch (error) {
      if (pending.current === controller) setMessage(controller.signal.aborted
        ? 'The page took too long. Paste the instructions below.'
        : (error as Error).message);
    } finally {
      window.clearTimeout(timer);
      if (pending.current === controller) setBusy(false);
    }
  };

  return (
    <section className="planner-editor-card assignment-import" aria-labelledby="assignment-import-heading">
      <h2 id="assignment-import-heading">Bring in assignment instructions</h2>
      <p>Read a public page if the site allows it, or paste the instructions yourself. For Canvas or another signed-in site, paste the text here. Study Forge never signs in for this import.</p>
      <label>Assignment link (optional)
        <input type="url" autoComplete="off" value={source} onChange={(event) => setSource(event.target.value)} disabled={busy} placeholder="https://school.example/assignment" />
      </label>
      {hasSourceError && <p className="muted">Use an HTTPS link without a password in it, or leave the link blank.</p>}
      <div className="assignment-import-actions">
        <button type="button" className="button" disabled={busy || !assignmentSource(source) || Boolean(text.trim())} onClick={() => void read()}>
          {busy ? 'Reading…' : 'Read public page'}
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      <label>Assignment text
        <textarea value={text} onChange={(event) => setText(event.target.value)} disabled={busy} maxLength={MAX_ASSIGNMENT_TEXT} rows={7} placeholder={'Title: Lab report\nDue: February 5, 2027\nInstructions: …\nRubric: …'} />
      </label>
      <div className="assignment-import-actions">
        <button type="button" className="button primary" disabled={busy || !text.trim() || hasSourceError} onClick={() => onPreview(draftAssignment(text, source))}>Preview assignment</button>
        {cancel}
      </div>
      <p className="muted small">Check the title, class, and deadline before saving. Nothing is added by previewing.</p>
    </section>
  );
}
