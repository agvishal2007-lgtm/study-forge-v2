import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { buildCitation, type CitationFields, type CitationSource, type CitationStyle } from '../data/citationRules';

const styles = {
  apa: 'APA 7',
  mla: 'MLA 9',
  chicago: 'Chicago 18 (bibliography)',
} satisfies Record<CitationStyle, string>;

const empty: CitationFields = {
  title: '', authors: '', publication: '', edition: '', publisher: '', site: '', url: '', accessed: '',
};

export function CitationPage() {
  const [style, setStyle] = useState<CitationStyle>('apa');
  const [source, setSource] = useState<CitationSource>('book');
  const [fields, setFields] = useState(empty);
  const [reviewed, setReviewed] = useState(false);
  const [message, setMessage] = useState('');
  const citation = useRef<HTMLParagraphElement>(null);
  const book = source === 'book';
  const result = reviewed ? buildCitation(style, source, fields) : null;

  const setField = (key: keyof CitationFields, value: string) => {
    setFields({ ...fields, [key]: value });
    setMessage('');
  };
  const copyCitation = async () => {
    if (!citation.current) return;
    const plain = citation.current.textContent?.trim() ?? '';
    const html = citation.current.innerHTML.trim();
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([plain], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      })]);
      setMessage('Citation copied.');
    } catch {
      try {
        await navigator.clipboard.writeText(plain);
        setMessage('Citation copied as plain text. Apply the italics shown in the preview.');
      } catch {
        setMessage('Select and copy the citation from the preview.');
      }
    }
  };

  return (
    <div className="page planner-form">
      <p><Link to="/notes">Back to Notes</Link></p>
      <h1>Citation generator</h1>
      <p className="muted">Format a book or web page for your reference list. Copy the details from the source so the citation reflects what you used.</p>
      <form onSubmit={(event) => { event.preventDefault(); setReviewed(true); setMessage(''); }}>
        <div className="form-row">
          <label>Citation style
            <select value={style} onChange={(event) => { setStyle(event.target.value as CitationStyle); setField('accessed', ''); }}>
              {Object.entries(styles).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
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
            <p ref={citation} style={{ overflowWrap: 'anywhere' }}>{result.parts.map((part, index) =>
              part.italic ? <em key={index}>{part.text}</em> : <span key={index}>{part.text}</span>,
            )}</p>
            <div className="session-actions"><button className="button quiet" type="button" onClick={() => void copyCitation()}>Copy citation</button></div>
            {message && <p role="status">{message}</p>}
          </section>
        ))}
    </div>
  );
}
