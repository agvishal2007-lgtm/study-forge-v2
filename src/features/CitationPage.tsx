import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CitationLists, CitationText } from './CitationLists';
import { addSavedCitation, copyCitations, listCitationLists } from '../data/citationLists';
import { useLive } from '../data/useLive';
import { buildCitation, CITATION_STYLE_NAMES, type CitationFields, type CitationSource, type CitationStyle } from '../data/citationRules';

const empty: CitationFields = {
  title: '', authors: '', publication: '', edition: '', publisher: '', site: '', url: '', accessed: '',
};

export function CitationPage() {
  const [style, setStyle] = useState<CitationStyle>('apa');
  const [source, setSource] = useState<CitationSource>('book');
  const [fields, setFields] = useState(empty);
  const [reviewed, setReviewed] = useState(false);
  const [message, setMessage] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [saving, setSaving] = useState(false);
  const { data, error } = useLive(listCitationLists);
  const lists = data ?? [];
  const selected = lists.find((list) => list.id === selectedId) ?? lists[0];
  const book = source === 'book';
  const result = reviewed ? buildCitation(style, source, fields) : null;

  const setField = (key: keyof CitationFields, value: string) => {
    setFields({ ...fields, [key]: value });
    setMessage('');
  };
  const saveCitation = async () => {
    if (!selected || !result || !('parts' in result) || saving) return;
    setSaving(true);
    try {
      await addSavedCitation(selected.id, style, result.parts);
      setMessage(`Saved to ${selected.name}.`);
    } catch (problem) {
      setMessage((problem as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page planner-form">
      <p><Link to="/notes">Back to Notes</Link></p>
      <h1>Citation generator</h1>
      <p className="muted">Format a book or web page for your reference list. Copy the details from the source so the citation reflects what you used.</p>
      {error && <p className="error" role="alert">Saved citation lists couldn’t be loaded. {error.message}</p>}
      {data && <CitationLists lists={lists} selected={selected} onSelect={setSelectedId} />}
      <form className="planner-group" onSubmit={(event) => { event.preventDefault(); setReviewed(true); setMessage(''); }}>
        <div className="form-row">
          <label>Citation style
            <select value={style} onChange={(event) => { setStyle(event.target.value as CitationStyle); setField('accessed', ''); }}>
              {Object.entries(CITATION_STYLE_NAMES).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
          </label>
          <label>Source type
            <select value={source} onChange={(event) => { setSource(event.target.value as CitationSource); setFields(empty); setReviewed(false); setMessage(''); }}>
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
          <input type="url" value={fields.url} placeholder="https://" onChange={(event) => setField('url', event.target.value)} />
        </label>
        {!book && (style !== 'chicago' || !fields.publication.trim()) && (
          <label>{style === 'apa' ? 'Retrieval date (only for content that regularly changes)' : 'Date accessed'}
            <input type="date" value={fields.accessed} onChange={(event) => setField('accessed', event.target.value)} />
          </label>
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
              {selected && <button className="button" type="button" disabled={saving} onClick={() => void saveCitation()}>Save to {selected.name}</button>}
            </div>
            {data && !selected && <p className="muted small">Create a saved citation list above to keep this entry.</p>}
            {message && <p role="status">{message}</p>}
          </section>
        ))}
    </div>
  );
}
