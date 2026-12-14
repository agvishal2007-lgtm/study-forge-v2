import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CitationLists, CitationText } from './CitationLists';
import { addSavedCitation, copyCitations, listCitationLists } from '../data/citationLists';
import { useLive } from '../data/useLive';
import { listPlannerItems } from '../data/planner';
import { researchSourceUrl } from '../data/researchSourceRules';
import { readResearchMetadata } from '../data/researchMetadata';
import { buildCitation, CITATION_STYLE_NAMES, type CitationFields, type CitationSource, type CitationStyle } from '../data/citationRules';

const empty: CitationFields = {
  title: '', authors: '', publication: '', edition: '', publisher: '', site: '', url: '', accessed: '',
};

export function CitationPage() {
  const [style, setStyle] = useState<CitationStyle>('apa');
  const [params] = useSearchParams();
  const [assignmentId, setAssignmentId] = useState(params.get('assignment') ?? '');
  const [claim, setClaim] = useState('');
  const [source, setSource] = useState<CitationSource>(assignmentId ? 'web' : 'book');
  const [fields, setFields] = useState(empty);
  const [reviewed, setReviewed] = useState(false);
  const [message, setMessage] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(false);
  const [metadataMessage, setMetadataMessage] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, []);
  const { data, error } = useLive(listCitationLists);
  const { data: assignments, error: assignmentError } = useLive(listPlannerItems);
  const assignment = assignments?.find((item) => item.id === assignmentId);
  const lists = data ?? [];
  const book = source === 'book';
  const research = !book && !!assignmentId;
  const selected = lists.find((list) => list.id === selectedId) ?? (research ? undefined : lists[0]);
  const url = researchSourceUrl(fields.url);
  const canSave = !research || Boolean(assignment && url);
  const result = reviewed ? buildCitation(style, source, fields) : null;

  const setField = (key: keyof CitationFields, value: string) => {
    setFields({ ...fields, [key]: value });
    setMessage('');
  };
  const readPage = async () => {
    if (!url || reading || book) return;
    const controller = new AbortController();
    pending.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    setReading(true);
    setMetadataMessage('');
    try {
      const metadata = await readResearchMetadata(url, controller.signal);
      if (pending.current !== controller) return;
      setFields((before) => before.url.trim() === fields.url.trim() ? {
        ...before, title: before.title || metadata.title, authors: before.authors || metadata.authors,
        publication: before.publication || metadata.publication, site: before.site || metadata.site,
      } : before);
      setMetadataMessage(Object.values(metadata).some(Boolean)
        ? 'Check the imported details against the page. Blank fields weren’t found; enter them if you know them.'
        : 'No citation details were found. You can enter them yourself.');
      setReviewed(false);
    } catch (problem) {
      if (pending.current === controller) setMetadataMessage(controller.signal.aborted
        ? 'The page took too long. You can enter its details yourself.'
        : (problem as Error).message);
    } finally {
      window.clearTimeout(timeout);
      if (pending.current === controller) {
        setReading(false);
        pending.current = null;
      }
    }
  };
  const saveCitation = async () => {
    if (!selected || !result || !('parts' in result) || saving || !canSave) return;
    setSaving(true);
    try {
      await addSavedCitation(selected.id, style, result.parts, research && url ? { assignmentId, url, claim } : undefined);
      setMessage(research && assignment ? `Saved to ${selected.name} and linked to ${assignment.title}.` : `Saved to ${selected.name}.`);
    } catch (problem) {
      setMessage((problem as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page planner-form">
      <p><Link className="button quiet back-link" to="/notes">Back to Notes</Link>{assignment && <> · <Link to={`/planner/${encodeURIComponent(assignment.id)}`}>Back to assignment</Link></>}</p>
      <h1>Citation generator</h1>
      <p className="muted">Format a book or web page for your reference list. Copy the details from the source so the citation reflects what you used.</p>
      {error && <p className="error" role="alert">Saved citation lists couldn’t be loaded. {error.message}</p>}
      {data && <CitationLists lists={lists} selected={selected} onSelect={setSelectedId} assignments={assignments} requireSelection={research} />}
      <form className="planner-group" onSubmit={(event) => { event.preventDefault(); setReviewed(true); setMessage(''); }}>
        <div className="form-row">
          <label>Citation style
            <select value={style} onChange={(event) => { setStyle(event.target.value as CitationStyle); setField('accessed', ''); }}>
              {Object.entries(CITATION_STYLE_NAMES).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
          </label>
          <label>Source type
            <select disabled={reading} value={source} onChange={(event) => { setSource(event.target.value as CitationSource); setFields(empty); setReviewed(false); setMessage(''); }}>
              <option value="book">Book</option>
              <option value="web">Web page</option>
            </select>
          </label>
        </div>
        <label>Title
          <input value={fields.title} onChange={(event) => setField('title', event.target.value)} />
        </label>
        <p className="muted small">{style === 'apa' ? 'Use sentence case for the title, keeping proper nouns capitalized.' : 'Capitalize the main words in the title.'}</p>
        <label>Authors (if listed)
          <textarea rows={3} value={fields.authors} onChange={(event) => setField('authors', event.target.value)} placeholder={'Rivera, Maya\nChen, Lin'} aria-describedby="citation-authors-help" />
        </label>
        <p className="muted small" id="citation-authors-help">Enter one author per line in source order. Use “Last name, First name” for a person, or the full name of an organization.</p>
        <div className="form-row">
          <label>{book ? 'Publication year' : 'Publication date'}
            <input value={fields.publication} placeholder={book ? '2027' : 'YYYY-MM-DD'} onChange={(event) => setField('publication', event.target.value)} />
          </label>
          {book && <label>Edition (if listed)
            <input value={fields.edition} placeholder="2nd ed." onChange={(event) => setField('edition', event.target.value)} />
          </label>}
          <label>{book ? 'Publisher' : 'Publishing organization (optional)'}
            <input value={fields.publisher} onChange={(event) => setField('publisher', event.target.value)} />
          </label>
        </div>
        {!book && <label>Website name<input value={fields.site} onChange={(event) => setField('site', event.target.value)} /></label>}
        <label>{book ? 'DOI link or URL (if applicable)' : 'Page URL'}
          <input type="url" disabled={reading} value={fields.url} placeholder="https://" onChange={(event) => setField('url', event.target.value)} />
        </label>
        {!book && <>
          <button type="button" className="button" disabled={!url || reading} onClick={() => void readPage()}>{reading ? 'Reading…' : 'Read public page'}</button>
          <p className="muted small">Reads citation details from the public page only, without signing in. If the website doesn’t allow reading from here, enter the details yourself.</p>
          {metadataMessage && <p role="status">{metadataMessage}</p>}
        </>}
        {!book && (style !== 'chicago' || !fields.publication.trim()) && (
          <label>{style === 'apa' ? 'Retrieval date (only for content that regularly changes)' : 'Date accessed'}
            <input type="date" value={fields.accessed} onChange={(event) => setField('accessed', event.target.value)} />
          </label>
        )}
        {!book && (
          <fieldset className="planner-group">
            <legend>Link this research source to an assignment (optional)</legend>
            <label>Assignment
              <select aria-label="Assignment" value={assignmentId} onChange={(event) => { setAssignmentId(event.target.value); setMessage(''); }}>
                <option value="">No assignment</option>
                {assignmentId && !assignment && <option disabled value={assignmentId}>{assignments ? 'Assignment no longer available' : 'Looking up assignment…'}</option>}
                {assignments?.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
              </select>
            </label>
            {assignmentError && <p role="alert">Assignments couldn’t be loaded.</p>}
            {research && <>
              <label>What claim does this source support?
                <textarea value={claim} rows={2} maxLength={600} onChange={(event) => { setClaim(event.target.value); setMessage(''); }} />
              </label>
              <p className="muted small">Copy the author, title, and date from the source. Study Forge won’t sign in for you. Only use a public link without an access token.</p>
              {fields.url.trim() && !url && <p className="muted small">This needs an HTTPS page link without private access information.</p>}
            </>}
          </fieldset>
        )}
        <div className="session-actions"><button className="button primary" type="submit">Generate citation</button></div>
      </form>
      {result && ('problem' in result
        ? <p className="error" role="alert">{result.problem}</p>
        : (
          <section className="what-if" aria-label="Citation preview">
            <h2>{style === 'mla' ? 'Works Cited entry' : style === 'chicago' ? 'Bibliography entry' : 'Reference entry'}</h2>
            <p style={{ overflowWrap: 'anywhere' }}><CitationText parts={result.parts} /></p>
            <div className="session-actions">
              <button className="button quiet" type="button" onClick={() => {
                void copyCitations([result.parts]).then(setMessage, () => setMessage('Select and copy the citation from the preview.'));
              }}>Copy citation</button>
              {selected && <button className="button" type="button" disabled={saving || !canSave} onClick={() => void saveCitation()}>{research ? 'Save and link to assignment' : `Save to ${selected.name}`}</button>}
            </div>
            {research && selected && <p className="muted small">This will go in <strong>{selected.name}</strong>{assignment && <> and link to <strong>{assignment.title}</strong></>}.</p>}
            {data && !selected && <p className="muted small">{lists.length ? 'Choose a saved citation list above before saving.' : 'Create a saved citation list above to keep this entry.'}</p>}
            {message && <p role="status">{message}</p>}
          </section>
        ))}
    </div>
  );
}
