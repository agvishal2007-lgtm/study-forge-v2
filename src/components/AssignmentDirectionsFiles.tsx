import { useId, useRef, useState } from 'react';
import { attachAssignmentDirectionsFile } from '../data/assignmentDirectionsFiles';
import { formatBytes } from '../data/format';

/** Attach the source files as-is. Screenshots are not interpreted or used to change the assignment. */
export function AssignmentDirectionsFiles({ itemId }: { itemId: string }) {
  const heading = useId();
  const picker = useRef<HTMLInputElement>(null);
  const running = useRef(false);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [problems, setProblems] = useState<string[]>([]);

  const attach = async () => {
    if (running.current || files.length === 0) return;
    running.current = true;
    setBusy(true);
    setProblems([]);
    setStatus('Attaching files…');
    try {
      const remaining: File[] = [];
      const errors: string[] = [];
      let saved = 0;
      let duplicates = 0;
      for (const file of files) {
        try {
          const result = await attachAssignmentDirectionsFile(itemId, file);
          if (result === 'attached') saved += 1;
          else duplicates += 1;
        } catch (error) {
          remaining.push(file);
          const detail = error instanceof DOMException && error.name === 'QuotaExceededError'
            ? 'This device is out of space. Free up space and try again.'
            : error instanceof Error ? error.message : 'Try selecting it again.';
          errors.push(`Couldn’t attach ${file.name}: ${detail}`);
        }
      }
      setFiles(remaining);
      setProblems(errors);
      setStatus([
        saved > 0 ? `${saved} ${saved === 1 ? 'file' : 'files'} attached. See Linked files and readings below.` : '',
        duplicates > 0 ? `${duplicates} ${duplicates === 1 ? 'file was' : 'files were'} already attached.` : '',
      ].filter(Boolean).join(' '));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby={heading} data-testid="assignment-directions-files">
      <h2 id={heading}>Attach instructions or screenshots</h2>
      <p className="muted small">Attach the original files to this assignment. Its title, dates, and written instructions won’t change.</p>
      <button className="button" type="button" disabled={busy} onClick={() => picker.current?.click()}>Choose files</button>
      <input
        type="file"
        hidden
        multiple
        ref={picker}
        data-testid="assignment-directions-picker"
        onChange={(event) => {
          const picked = Array.from(event.currentTarget.files ?? []);
          if (picked.length > 0) {
            setFiles(picked);
            setStatus('');
            setProblems([]);
          }
          event.currentTarget.value = '';
        }}
      />
      {files.length > 0 && (
        <div>
          <ul aria-label="Files to attach" className="plain-list">
            {files.map((file, index) => <li key={index}>{file.name} <span className="muted small">({formatBytes(file.size)})</span></li>)}
          </ul>
          <div className="session-actions">
            <button className="button primary" type="button" disabled={busy} onClick={() => void attach()}>{busy ? 'Attaching files…' : 'Attach selected files'}</button>
            <button className="button" type="button" disabled={busy} onClick={() => { setFiles([]); setProblems([]); setStatus(''); }}>Clear selection</button>
          </div>
        </div>
      )}
      {status && <p role="status">{status}</p>}
      {problems.length > 0 && <ul role="alert" className="error">{problems.map((error, index) => <li key={index}>{error}</li>)}</ul>}
    </section>
  );
}
