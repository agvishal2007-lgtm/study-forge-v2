import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { listCitationLists } from '../data/citationLists';
import { plainNote } from '../data/noteFormat';
import { getNote, noteLabel } from '../data/notes';
import { useLive } from '../data/useLive';
import { wordChoices } from '../data/wordChoice';
import { addWritingEntry, listWritingEntries, removeWritingEntry, updateWritingEntry, type WritingEntry, type WritingKind } from '../data/writingEntries';

const tools = {
  rubric: { name: 'Rubric checklist', title: 'Requirement', detail: 'Where your draft meets it', location: 'Section or page', save: 'Add rubric item' },
  claim: { name: 'Claim-to-source tracker', title: 'Claim', detail: 'Source or citation', location: 'Page, section, or timestamp', save: 'Add claim' },
  revision: { name: 'Revision log', title: 'What changed', detail: 'Why you changed it', location: 'Section or page', save: 'Log revision' },
};

function EntryList({ kind, noteId, entries, sources }: { kind: WritingKind; noteId: string; entries: WritingEntry[]; sources: { id: string; text: string }[] }) {
  const config = tools[kind];
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const [location, setLocation] = useState('');
  const [edit, setEdit] = useState<WritingEntry>();
  const [remove, setRemove] = useState<WritingEntry>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const perform = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try { await action(); } catch (problem) { setError((problem as Error).message); } finally { setBusy(false); }
  };
  const reset = () => { setEdit(undefined); setTitle(''); setDetail(''); setLocation(''); };
  return (
    <details className="bulk-paste">
      <summary>{config.name} ({entries.length})</summary>
      {kind === 'rubric' && <p className="muted small">Add each requirement from your instructor, then mark it checked after reviewing your draft.</p>}
      <form className="card-form" onSubmit={(event) => {
        event.preventDefault();
        const changes = { title: title.trim(), detail: detail.trim(), location: location.trim() };
        if (busy || !changes.title) return;
        void perform(async () => {
          if (edit) await updateWritingEntry(edit.id, changes);
          else await addWritingEntry(noteId, { ...changes, kind, done: false });
          reset();
        });
      }}>
        <label>{config.title}<textarea rows={2} value={title} maxLength={3000} onChange={(event) => setTitle(event.target.value)} /></label>
        {kind === 'claim' && sources.length > 0 && (
          <label>Use a saved citation
            <select aria-label="Use a saved citation" value="" onChange={(event) => {
              const source = sources.find((entry) => entry.id === event.target.value);
              if (source) setDetail(source.text);
            }}>
              <option value="">Choose a citation</option>
              {sources.map((source) => <option key={source.id} value={source.id}>{source.text.slice(0, 160)}</option>)}
            </select>
          </label>
        )}
        <label>{config.detail}<textarea rows={2} value={detail} maxLength={12000} onChange={(event) => setDetail(event.target.value)} /></label>
        <label>{config.location}<input value={location} maxLength={180} onChange={(event) => setLocation(event.target.value)} /></label>
        <div className="session-actions">
          <button className="button primary" disabled={!title.trim() || busy}>{edit ? 'Save changes' : config.save}</button>
          {edit && <button className="button" type="button" onClick={reset}>Cancel edit</button>}
        </div>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {entries.length > 0 && <ul className="planner-list writing-records">
        {(kind === 'rubric' ? [...entries].reverse() : entries).map((entry) => (
          <li key={entry.id} className="planner-row">
            <div className="planner-main">
              {kind === 'rubric'
                ? <label><input type="checkbox" checked={entry.done} disabled={busy} onChange={(event) => { const done = event.target.checked; void perform(() => updateWritingEntry(entry.id, { done })); }} /> {entry.title}</label>
                : <strong>{entry.title}</strong>}
              {entry.detail && <span>{entry.detail}</span>}
              {entry.location && <span className="muted">{entry.location}</span>}
              {kind === 'revision' && <time className="muted" dateTime={new Date(entry.createdAt).toISOString()}>{new Date(entry.createdAt).toLocaleDateString()}</time>}
            </div>
            <div className="row-actions">
              <button type="button" className="button quiet" onClick={() => { setEdit(entry); setTitle(entry.title); setDetail(entry.detail); setLocation(entry.location); }}>Edit</button>
              <button type="button" className="text-button danger-text" onClick={() => setRemove(entry)}>Remove</button>
            </div>
          </li>
        ))}
      </ul>}
      {remove && <ConfirmDialog title="Remove this entry?" confirmLabel="Remove entry" onCancel={() => setRemove(undefined)} onConfirm={() => {
        if (edit?.id === remove.id) reset();
        void perform(() => removeWritingEntry(remove.id));
        setRemove(undefined);
      }}><p>{remove.title}</p></ConfirmDialog>}
    </details>
  );
}

export function WritingToolsPage() {
  const { id = '' } = useParams();
  const [query, setQuery] = useState('');
  const { data, error } = useLive(async () => {
    const [note, entries, lists] = await Promise.all([getNote(id), listWritingEntries(id), listCitationLists()]);
    return { note, entries, sources: lists.flatMap((list) => list.citations.map((citation) => ({ id: citation.id, text: citation.parts.map((part) => part.text).join('').trim() }))) };
  }, [id]);
  if (error) return <p className="page error" role="alert">{error.message}</p>;
  if (!data) return <p className="page muted">Loading…</p>;
  if (!data.note) return <div className="page"><h1>Open a saved draft</h1><Link className="button" to="/notes">Go to Notes</Link></div>;
  const suggestions = wordChoices(plainNote(data.note.body), query);
  return (
    <div className="page">
      <Link className="button quiet back-link" to={`/notes/${id}`}>Back to draft</Link>
      <h1>Claims, sources and revisions</h1>
      <p className="muted">{noteLabel(data.note)}</p>
      <p><Link className="button" to={`/planner/rubric-review?note=${encodeURIComponent(id)}`}>Check my writing</Link></p>
      {(Object.keys(tools) as WritingKind[]).map((kind) => <EntryList key={`${id}:${kind}`} kind={kind} noteId={id} sources={data.sources} entries={data.entries.filter((entry) => entry.kind === kind)} />)}
      <details className="bulk-paste">
        <summary>Word-choice checker</summary>
        <p className="muted small">Review common words and phrases from your saved draft, or look up a phrase. Choose the wording that preserves your meaning.</p>
        <label>Look up a word or phrase<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="utilize" /></label>
        {suggestions.length > 0
          ? <ul className="planner-list writing-records">{suggestions.map(({ phrase, options, tip }) => <li className="planner-row" key={phrase}><div className="planner-main"><strong>{phrase}</strong><span>{options}</span><span className="muted">{tip}</span></div></li>)}</ul>
          : <p className="muted">{query ? 'No entry in this word-choice guide.' : 'No phrases from this guide were found in your draft.'}</p>}
      </details>
    </div>
  );
}
