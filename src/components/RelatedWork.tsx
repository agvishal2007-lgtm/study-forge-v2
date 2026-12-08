import { useState } from 'react';
import { Link } from 'react-router-dom';
import { listPlannerItems } from '../data/planner';
import { isDone } from '../data/plannerRules';
import { setAssignmentLink } from '../data/reading';
import { listAllMaterials } from '../data/store';
import { useLive } from '../data/useLive';
import { listCitationLists, updateAssignmentResearch } from '../data/citationLists';
import { ConfirmDialog } from './ConfirmDialog';
import { CitationText } from '../features/CitationLists';

/** On a file: the assignments it's linked to, and a way to link it to another. Dates are never touched. */
export function RelatedAssignments({ materialId, courseId }: { materialId: string; courseId: string | null }) {
  const { data: items } = useLive(listPlannerItems);
  const [pick, setPick] = useState('');
  if (!items) return null;
  const linked = items.filter((item) => item.materialIds?.includes(materialId));
  const candidates = items.filter((item) => !item.materialIds?.includes(materialId) && !isDone(item))
    .sort((a, b) => Number(b.courseId === courseId) - Number(a.courseId === courseId) || (a.dueDate || '9').localeCompare(b.dueDate || '9'));
  return (
    <section className="related-work" aria-labelledby="related-heading" data-testid="related-assignments">
      <h2 id="related-heading">Related assignments</h2>
      {linked.length === 0
        ? <p className="muted small">Not linked to any assignment yet.</p>
        : (
          <ul className="plain-list">
            {linked.map((item) => (
              <li key={item.id} className="bookmark-row">
                <Link to={`/planner/${item.id}`}>{item.title}</Link>
                <button className="text-button" onClick={() => void setAssignmentLink(item.id, materialId, false)} aria-label={`Unlink ${item.title}`}>Unlink</button>
              </li>
            ))}
          </ul>
        )}
      {candidates.length > 0 && (
        <div className="inline-form">
          <label>Link to an assignment
            <select value={pick} onChange={(event) => setPick(event.target.value)}>
              <option value="">Choose one</option>
              {candidates.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
          </label>
          <button className="button" disabled={!pick} onClick={() => { void setAssignmentLink(pick, materialId, true); setPick(''); }}>Link</button>
        </div>
      )}
    </section>
  );
}

/** On an assignment: the files and links tied to it. */
export function LinkedFiles({ itemId }: { itemId: string }) {
  const { data } = useLive(async () => ({ items: await listPlannerItems(), materials: await listAllMaterials() }));
  const item = data?.items.find((entry) => entry.id === itemId);
  const files = data?.materials.filter((material) => item?.materialIds?.includes(material.id) && material.status !== 'trashed') ?? [];
  if (!item) return null;
  return (
    <>
    <section className="related-work" aria-labelledby="linked-files-heading" data-testid="linked-files">
      <h2 id="linked-files-heading">Linked files and readings</h2>
      {files.length === 0
        ? <p className="muted small">None yet. Open a file or link and use Link to an assignment.</p>
        : <ul className="plain-list">{files.map((file) => <li key={file.id}><Link to={`/files/${file.id}`}>{file.name}</Link></li>)}</ul>}
    </section>
    <AssignmentResearchSources key={itemId} itemId={itemId} />
    </>
  );
}

function AssignmentResearchSources({ itemId }: { itemId: string }) {
  const { data, error } = useLive(listCitationLists);
  type SourceEdit = { id: string; original: string };
  const [edit, setEdit] = useState<SourceEdit | null>(null);
  const [draft, setDraft] = useState('');
  const [unlinking, setUnlinking] = useState<SourceEdit | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [failure, setFailure] = useState('');
  const entries = (data ?? []).flatMap((list) => list.citations.flatMap((entry) => entry.research?.assignmentId === itemId
    ? [{ ...entry, research: entry.research, listName: list.name }] : []));
  const change = async (source: SourceEdit, action: { claim: string } | { unlink: true }) => {
    setBusy(true);
    setStatus('');
    setFailure('');
    try {
      await updateAssignmentResearch(source.id, itemId, source.original, action);
      setStatus('unlink' in action ? 'Source unlinked. Your citation and evidence note are still in the saved list.' : 'Evidence note saved.');
      setEdit(null);
    } catch (problem) {
      setFailure(problem instanceof Error ? problem.message : 'Couldn’t update this source.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="related-work" aria-labelledby="research-sources-heading" data-testid="assignment-research">
      <h2 id="research-sources-heading">Research sources</h2>
      <p><Link className="button" to={`/notes/citations?assignment=${encodeURIComponent(itemId)}`}>Add research source</Link></p>
      {error && <p role="alert">Saved citations couldn’t be loaded.</p>}
      {data && entries.length === 0 && <p className="muted small">No research sources linked yet.</p>}
      {entries.length > 0 && <ul className="plain-list">
        {entries.map((entry) => {
          const source = { id: entry.id, original: entry.research.claim };
          return <li key={entry.id}>
            <p style={{ overflowWrap: 'anywhere' }}><CitationText parts={entry.parts} /></p>
            {entry.research.claim && <p>Supports: {entry.research.claim}</p>}
            <p className="muted small">In {entry.listName} · <a href={entry.research.url} target="_blank" rel="noopener noreferrer">Open source</a></p>
            {edit?.id === entry.id
              ? <form onSubmit={(event) => { event.preventDefault(); if (!busy) void change(edit, { claim: draft }); }}>
                <label>What claim does this source support?
                  <textarea rows={2} maxLength={600} value={draft} onChange={(event) => setDraft(event.target.value)} />
                </label>
                <div className="session-actions">
                  <button type="submit" className="button" disabled={busy || draft.trim() === edit.original}>Save evidence note</button>
                  <button type="button" className="button quiet" disabled={busy} onClick={() => { setEdit(null); setFailure(''); }}>Cancel</button>
                </div>
              </form>
              : <div className="session-actions">
                <button type="button" className="button quiet" disabled={busy || !!edit} onClick={() => { setFailure(''); setStatus(''); setDraft(source.original); setEdit(source); }}>
                  {source.original ? 'Edit evidence note' : 'Add evidence note'}
                </button>
                <button type="button" className="button quiet" disabled={busy || !!edit} onClick={() => { setFailure(''); setStatus(''); setUnlinking(source); }}>
                  Unlink from assignment
                </button>
              </div>}
          </li>;
        })}
      </ul>}
      {status && <p role="status">{status}</p>}
      {failure && <p role="alert" className="error">{failure}</p>}
      {unlinking && <ConfirmDialog
        title="Unlink this research source?"
        confirmLabel="Unlink source"
        onCancel={() => setUnlinking(null)}
        onConfirm={() => { void change(unlinking, { unlink: true }); setUnlinking(null); }}
      >
        The citation and its evidence note will stay in the saved citation list.
      </ConfirmDialog>}
    </section>
  );
}
