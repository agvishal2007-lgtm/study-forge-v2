import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { answerPodcastQuestion, type LocalPodcastAnswer } from '../data/podcastAnswers';
import { findPodcastExcerpts, type PodcastExcerpt } from '../data/podcastQuestions';
import { podcastBroaderWebUrl, searchPodcastWeb, type PodcastWebResult } from '../data/podcastWebSearch';
import type { StudyLectureChapter } from '../data/studyLecture';
import styles from './StudyPodcastPlayer.module.css';

export type PodcastSource = {
  chapters: readonly StudyLectureChapter[];
  active: number;
  truncated: boolean;
  resolveTimestamp?: (sourceStart: number) => { href: string; label: string } | null;
};

type SourceAnswer = { exact: PodcastExcerpt[]; candidates: PodcastExcerpt[]; model?: LocalPodcastAnswer };
type WebAnswer = { results: PodcastWebResult[]; model?: LocalPodcastAnswer };

export function PodcastQuestionPanel({ podcast, source, paused, actions }: {
  podcast: PodcastSource; source: string; paused?: boolean; actions?: ReactNode;
}) {
  const heading = useId();
  const questionId = useId();
  const searchId = useId();
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState<SourceAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [webResult, setWebResult] = useState<WebAnswer | null>(null);
  const [webError, setWebError] = useState('');
  const [webBusy, setWebBusy] = useState(false);
  const sourceRequest = useRef<AbortController | undefined>(undefined);
  const webRequest = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => { sourceRequest.current?.abort(); webRequest.current?.abort(); }, []);

  async function ask(allowDownload = false) {
    if (!question.trim()) return;
    sourceRequest.current?.abort();
    const request = new AbortController();
    sourceRequest.current = request;
    const exact = findPodcastExcerpts(podcast.chapters, question, podcast.active);
    const candidates = findPodcastExcerpts(podcast.chapters, question, podcast.active, true);
    setResult({ exact, candidates });
    setBusy(true);
    const answer = await answerPodcastQuestion(question, candidates.map(item => item.text),
      AbortSignal.any([request.signal, AbortSignal.timeout(allowDownload ? 180_000 : 35_000)]), allowDownload);
    if (request.signal.aborted) return;
    setResult({ exact, candidates, model: answer });
    setBusy(false);
  }

  async function search() {
    if (!query.trim()) return;
    webRequest.current?.abort();
    const request = new AbortController();
    webRequest.current = request;
    setWebBusy(true);
    setWebResult(null);
    setWebError('');
    try {
      const results = await searchPodcastWeb(query, AbortSignal.any([request.signal, AbortSignal.timeout(12_000)]));
      if (request.signal.aborted) return;
      setWebResult({ results });
      const model = await answerPodcastQuestion(query, results.map(item => item.excerpt),
        AbortSignal.any([request.signal, AbortSignal.timeout(25_000)]));
      if (!request.signal.aborted) setWebResult({ results, model });
    } catch {
      if (!request.signal.aborted) setWebError('Wikipedia search didn’t load. Check your connection, try again, or open the broader web search.');
    } finally {
      if (!request.signal.aborted) setWebBusy(false);
    }
  }

  function lectureLink(excerpt: PodcastExcerpt, quote = excerpt.text) {
    const link = podcast.resolveTimestamp?.(excerpt.sourceStart + Math.max(0, excerpt.text.indexOf(quote)));
    return link && <a href={link.href} target="_blank" rel="noopener noreferrer">{link.label} (new tab)</a>;
  }

  return <section className={styles.panel} aria-labelledby={heading}>
    <h4 id={heading}>Ask about the source</h4>
    <p className="muted small">{paused ? 'The podcast stays paused while you ask. ' : ''}Your material stays on this device.
      {podcast.truncated ? ' Answers only use the portion included in this lesson.' : ''}</p>
    <form onSubmit={event => { event.preventDefault(); void ask(); }}>
      <label htmlFor={questionId}>Your question</label>
      <input id={questionId} autoFocus={paused} type="text" maxLength={250} value={question}
        onChange={event => { sourceRequest.current?.abort(); setQuestion(event.target.value); setResult(null); setBusy(false); }}
        placeholder="What causes condensation?" />
      <button className="button" type="submit" disabled={!question.trim() || busy}>Ask Study Forge</button>
    </form>
    <div aria-live="polite" aria-busy={busy}>
      {busy && <p>Checking the study source…</p>}
      {result?.model?.status === 'answer' && <>
        <p><strong>Answer from your study material</strong></p>
        <ol className={styles.matches}>{result.model.lines.map((line, index) => {
          const evidence = result.candidates[line.citation - 1];
          return <li key={index}>
            <p>{line.answer}</p>
            <strong>Chapter {evidence.chapter + 1}: {evidence.title}</strong>
            <blockquote>{line.quote}</blockquote>
            {lectureLink(evidence, line.quote)}
          </li>;
        })}</ol>
      </>}
      {result && result.model?.status !== 'answer' && (result.exact.length ? <>
        <p><strong>What your source says</strong></p>
        <ol className={styles.matches}>{result.exact.map(excerpt => <li key={excerpt.sourceStart}>
          <strong>Chapter {excerpt.chapter + 1}: {excerpt.title}</strong>
          <blockquote>{excerpt.text}</blockquote>
          {lectureLink(excerpt)}
        </li>)}</ol>
        {result.model?.status === 'not-enough' && <p className="muted small">These passages mention your terms but may not fully answer the question.</p>}
      </> : !busy && <p>No matching passage in this lesson. There isn’t enough matching source text to answer that. Try a term used in the material, or search the web separately.</p>)}
      {result && !busy && (result.model?.status === 'unavailable' || result.model?.status === 'error') &&
        <p className="muted small">A written answer wasn’t available from this browser’s on-device model. Any passages shown above are direct quotes.</p>}
      {result && !busy && result.model?.status === 'not-ready' && <>
        <p className="muted small">This browser can download a model to write answers on your device. A first download can take time.</p>
        <button className="button" type="button" onClick={() => void ask(true)}>Enable on-device answers</button>
      </>}
      {result && <a href={source} target="_blank" rel="noopener noreferrer">Open original source (new tab)</a>}
    </div>
    <details className={styles.web}>
      <summary>Search the web separately</summary>
      <p className="muted small">Only the search terms you enter here are sent to Wikipedia. Your question and study material aren’t sent automatically.</p>
      <form onSubmit={event => { event.preventDefault(); void search(); }}>
        <label htmlFor={searchId}>Public search terms</label>
        <input id={searchId} type="search" maxLength={160} value={query}
          onChange={event => { webRequest.current?.abort(); setQuery(event.target.value); setWebResult(null); setWebError(''); setWebBusy(false); }}
          placeholder="e.g., condensation and dew point" />
        <button className="button" type="submit" disabled={!query.trim() || webBusy}>Search Wikipedia</button>
        {query.trim() && <a href={podcastBroaderWebUrl(query)} target="_blank" rel="noopener noreferrer">Search the wider web (new tab)</a>}
      </form>
      <div aria-live="polite">
        {webBusy && <p>Checking public sources…</p>}
        {webError && <p>{webError}</p>}
        {webResult && (webResult.results.length ? <>
          <p><strong>Public web results from Wikipedia</strong></p>
          {webResult.model?.status === 'answer' ? <ol className={styles.matches}>{webResult.model.lines.map((line, index) => {
            const item = webResult.results[line.citation - 1];
            return <li key={index}><p>{line.answer}</p><blockquote>{line.quote}</blockquote>
              <a href={item.url} target="_blank" rel="noopener noreferrer">{item.title} (new tab)</a></li>;
          })}</ol> : <ol className={styles.matches}>{webResult.results.map(item => <li key={item.url}>
            <a href={item.url} target="_blank" rel="noopener noreferrer">{item.title} (new tab)</a>
            <blockquote>{item.excerpt}</blockquote>
          </li>)}</ol>}
        </> : <p>No public results found. Try a shorter search or use the wider web link.</p>)}
      </div>
    </details>
    {actions && <div className={styles.actions}>{actions}</div>}
  </section>;
}
