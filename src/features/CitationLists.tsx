import { useState } from 'react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { copyCitations, relinkSavedResearch, removeSavedCitation, saveCitationList, type CitationList, type SavedCitation } from '../data/citationLists';
import type { PlannerItem } from '../data/types';
import { CITATION_STYLE_NAMES, type CitationPart } from '../data/citationRules';

export function CitationText({ parts }: { parts: CitationPart[] }) {
  return <>{parts.map((part, index) => part.italic ? <em key={index}>{part.text}</em> : <span key={index}>{part.text}</span>)}</>;
}

export function CitationLists({ lists, selected, onSelect, assignments = [], requireSelection = false }: {
  lists: CitationList[];
  selected?: CitationList;
  onSelect: (id: string) => void;
  assignments?: Pick<PlannerItem, 'id' | 'title'>[];
  requireSelection?: boolean;
}) {
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState('');
  const [removing, setRemoving] = useState<SavedCitation | null>(null);

  const [relink, setRelink] = useState<{ sourceId: string; assignmentId: string } | null>(null);

  const act = async (action: () => Promise<void>) => {
    setBusy(true);
    setMessage('');
    setFailure('');
    try { await action(); } catch (error) { setFailure((error as Error).message); } finally { setBusy(false); }
  };

  const copyList = async () => {
    if (!selected) return;
    try {
      const unique = new Map(selected.citations.map(({ style, parts }) => [JSON.stringify([style, parts]), parts]));
      setMessage(await copyCitations([...unique.values()]));
    } catch {
      setMessage('Select and copy the citations shown below.');
    }
  };

  return (
    <details className="bulk-paste" data-testid="citation-lists">
      <summary>Saved citation lists</summary>
      <p className="muted small">Keep a list for a class, an assignment, or a research project.</p>
      {lists.length > 0 && (
        <label>Citation list
          <select aria-label="Citation list" value={selected?.id ?? ''} onChange={(event) => {
            onSelect(event.target.value);
            setRenaming(false);
            setRelink(null);
            setName('');
            setMessage('');
            setFailure('');
          }}>
            {requireSelection && <option value="">Choose a citation list</option>}
            {lists.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}
          </select>
        </label>
      )}
      <form className="inline-form" onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        void act(async () => {
          const id = await saveCitationList(name, renaming ? selected?.id : undefined);
          onSelect(id);
          setName('');
          setRenaming(false);
          setMessage(renaming ? 'List renamed.' : 'List created.');
        });
      }}>
        <label>{renaming ? 'Rename list' : 'New list name'}
          <input value={name} maxLength={40} onChange={(event) => setName(event.target.value)} placeholder="ACC 211 — Final paper" />
        </label>
        <button type="submit" className="button" disabled={busy || !name.trim()}>{renaming ? 'Save name' : 'Create list'}</button>
        {renaming && <button type="button" className="button quiet" onClick={() => { setRenaming(false); setName(''); }}>Cancel</button>}
      </form>
      {selected && (
        <>
          <div className="session-actions">
            {!renaming && <button type="button" className="button quiet" onClick={() => { setRenaming(true); setName(selected.name); }}>Rename this list</button>}
            {selected.citations.length > 0 && <button type="button" className="button quiet" onClick={() => void copyList()}>Copy all citations</button>}
          </div>
          {selected.citations.length === 0
            ? <p className="muted">This list is empty. Generate a citation below to add one.</p>
            : <ul className="bulk-list" aria-label="Saved citations">
              {selected.citations.map((entry) => (
                <li key={entry.id}>
                  <span className="small muted">{CITATION_STYLE_NAMES[entry.style]}</span>
                  <p style={{ overflowWrap: 'anywhere' }}><CitationText parts={entry.parts} /></p>
                  {entry.research && !entry.research.assignmentId && <>
                    <p className="muted small">
                      Not linked to an assignment · <a href={entry.research.url} target="_blank" rel="noopener noreferrer">Open source</a>
                    </p>
                    {relink?.sourceId === entry.id ? <form className="inline-form" onSubmit={(event) => {
                      event.preventDefault();
                      if (busy || !relink.assignmentId) return;
                      void act(async () => {
                        const assignment = assignments.find(({ id }) => id === relink.assignmentId);
                        await relinkSavedResearch(entry.id, relink.assignmentId);
                        setRelink(null);
                        setMessage(assignment ? `Source linked to ${assignment.title}.` : 'Source linked.');
                      });
                    }}>
                      <label>Assignment for this saved source
                        <select value={relink.assignmentId} onChange={(event) => setRelink({ sourceId: entry.id, assignmentId: event.target.value })}>
                          <option value="">Choose an assignment</option>
                          {assignments.map(({ id, title }) => <option value={id} key={id}>{title}</option>)}
                        </select>
                      </label>
                      <button className="button" type="submit" disabled={busy || !relink.assignmentId}>Link saved source</button>
                      <button className="button quiet" type="button" disabled={busy} onClick={() => { setRelink(null); setFailure(''); }}>Cancel</button>
                    </form> : assignments.length > 0 && <button className="text-button" type="button" disabled={busy || !!relink}
                      onClick={() => { setMessage(''); setFailure(''); setRelink({ sourceId: entry.id, assignmentId: '' }); }}>Link to assignment</button>}
                  </>}
                  {entry.research?.claim && <p className="muted small">Supports: {entry.research.claim}</p>}
                  <button type="button" className="text-button danger-text" onClick={() => setRemoving(entry)}>Remove citation</button>
                </li>
              ))}
            </ul>}
        </>
      )}
      {message && <p role="status">{message}</p>}
      {failure && <p role="alert" className="error">{failure}</p>}
      {removing && (
        <ConfirmDialog
          title="Remove this citation?"
          confirmLabel="Remove citation"
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            void act(async () => { await removeSavedCitation(removing.id); setMessage('Citation removed.'); });
            setRemoving(null);
          }}
        >
          This removes the entry from this list.
        </ConfirmDialog>
      )}
    </details>
  );
}
