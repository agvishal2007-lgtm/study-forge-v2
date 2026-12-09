import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { answerPodcastQuestion, type LocalPodcastAnswer } from '../data/podcastAnswers';
import { findStudyQuote, QUOTE_SEARCH_LENGTH, type QuoteHit } from '../data/multiQuoteLookup';
import { citationSourceUrl } from '../data/sourcePassage';
import './PassageReader.css';

type ReaderProps = {
  read: () => Promise<string>;
  sourcePath: string;
  selectionRoot?: { readonly current: HTMLElement | null };
  locate?: (offset: number, quote: string) => string | null;
};

export function PassageReader({ read, sourcePath, selectionRoot, locate }: ReaderProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<QuoteHit[] | null>(null);
  const [selected, setSelected] = useState<QuoteHit | null>(null);
  const [answer, setAnswer] = useState<LocalPodcastAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [truncated, setTruncated] = useState(false);
  const request = useRef<AbortController | null>(null);
  const preview = useRef<HTMLPreElement>(null);
  const queryInput = useRef<HTMLInputElement>(null);
  useEffect(() => () => request.current?.abort(), []);

  const scopedSelection = () => {
    const selection = window.getSelection();
    const root = selectionRoot?.current;
    return root && selection?.anchorNode && selection.focusNode &&
      root.contains(selection.anchorNode) && root.contains(selection.focusNode)
      ? selection.toString().trim() : '';
  };
  const find = (body: string, value: string) => findStudyQuote([{ body, id: sourcePath, title: '' }], value);
  const clearAnswer = () => {
    request.current?.abort();
    setAnswer(null);
    setSelected(null);
    setBusy(false);
  };
  const show = async () => {
    const value = scopedSelection();
    const passage = value.slice(0, 300);
    setOpen(true);
    if (passage) setQuery(passage);
    if (value.length > 300) setError('Using the first 300 characters of your selection. Choose a shorter passage for a closer check.');
    setBusy(true);
    const controller = new AbortController();
    request.current?.abort();
    request.current = controller;
    try {
      const original = await read();
      if (controller.signal.aborted) return;
      const available = original.slice(0, QUOTE_SEARCH_LENGTH);
      setTruncated(original.length > available.length);
      setText(available);
      if (!available.trim()) setError('No readable text was found. For a scan or image, index it in Search first.');
      if (passage && available.trim()) setHits(find(available, passage));
      requestAnimationFrame(() => { if (!controller.signal.aborted) queryInput.current?.focus(); });
    } catch {
      if (!controller.signal.aborted) setError('Study Forge couldn’t read this copy. The original hasn’t changed.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  const explain = async (hit: QuoteHit, allowDownload = false) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setSelected(hit);
    setAnswer(null);
    setBusy(true);
    const context = [hit.before + hit.quote + hit.after];
    const result = await answerPodcastQuestion(
      'Explain this exact passage in plain English, using the surrounding text as context: ' + hit.quote.slice(0, 165),
      context, controller.signal, allowDownload,
    );
    if (!controller.signal.aborted) {
      setBusy(false);
      setAnswer(result);
    }
  };
  const sourceTarget = (hit: QuoteHit) => {
    const path = locate?.(hit.offset, hit.quote) ?? sourcePath;
    const base = new URL(window.location.href);
    base.hash = path;
    const citeUrl = citationSourceUrl(base.href, hit.offset, hit.quote);
    return citeUrl ? new URL(citeUrl).hash.slice(1) : path;
  };

  return <section className="file-notes passage-reader" aria-labelledby={id}>
    <h2 id={id}>Study Reader</h2>
    <p className="muted small">Find a passage, see the surrounding text, and return to the original. Where supported, get a plain-language explanation on this device.</p>
    {!open ? <button type="button" className="button" onPointerDown={event => {
      if (scopedSelection() && event.pointerType === 'mouse') event.preventDefault();
    }} onClick={() => void show()}>Open passage tools</button> : <>
      <button type="button" className="button" onClick={() => {
        clearAnswer(); setOpen(false); setQuery(''); setText(''); setHits(null); setError('');
      }}>Close passage tools</button>
      {error && <p className="notice" role="status">{error}</p>}
      {!text && busy && <p role="status">Reading the saved source…</p>}
      {!!text.trim() && <>
        {truncated && <p className="muted small">Searching the first 60,000 characters of readable text.</p>}
        <form className="passage-search" onSubmit={event => {
          event.preventDefault(); clearAnswer(); setHits(find(text, query));
        }}>
          <label htmlFor={id + '-quote'}>Words from this source</label>
          <input id={id + '-quote'} ref={queryInput} maxLength={300} value={query} onChange={event => setQuery(event.target.value)} />
          <button type="submit" className="button" disabled={query.trim().length < 4}>Find passage</button>
        </form>
        <details>
          <summary>Browse readable text</summary>
          <pre ref={preview} tabIndex={0} className="passage-text">{text}</pre>
          <button type="button" className="button" onPointerDown={event => {
            if (event.pointerType === 'mouse') event.preventDefault();
          }} onClick={() => {
            const selection = window.getSelection();
            if (!selection?.anchorNode || !selection.focusNode ||
              !preview.current?.contains(selection.anchorNode) || !preview.current.contains(selection.focusNode)) {
              setError('Select words in the readable text above, then try again.'); return;
            }
            const value = selection.toString().trim();
            if (value.length < 4 || value.length > 300) { setError('Select 4 to 300 characters.'); return; }
            setError(''); clearAnswer(); setQuery(value); setHits(find(text, value));
          }}>Find selected words</button>
        </details>
        {hits && <p aria-live="polite">{hits.length ? (hits.length === 12 ? 'Showing the first 12 matches.' : `${hits.length} ${hits.length === 1 ? 'match' : 'matches'}.`) : 'No exact match in the readable text. Try fewer words or check the original.'}</p>}
        {hits?.map(hit => <article key={hit.offset} className="passage-match">
          <p>{hit.before}<mark>{hit.quote}</mark>{hit.after}</p>
          <div className="row-actions">
            <Link className="button" to={sourceTarget(hit)}>Open original passage</Link>
            <button type="button" className="button" disabled={busy} onClick={() => void explain(hit)}>Explain this passage</button>
          </div>
          {selected?.offset === hit.offset && <div aria-live="polite">
            {busy && <p>Checking this passage on your device…</p>}
            {answer?.status === 'answer' && <ul>{answer.lines.map((line, index) =>
              <li key={index}>{line.answer} <q>{line.quote}</q></li>)}</ul>}
            {answer && answer.status !== 'answer' && <p>No generated explanation is available. The highlighted passage and surrounding text are shown above.</p>}
            {answer?.status === 'not-ready' && <button type="button" className="button" onClick={() => void explain(hit, true)}>Set up on-device explanations (may download)</button>}
          </div>}
        </article>)}
      </>}
    </>}
  </section>;
}
