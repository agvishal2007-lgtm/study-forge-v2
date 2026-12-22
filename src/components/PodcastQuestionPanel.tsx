import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { answerPodcastQuestion, type LocalPodcastAnswer } from '../data/podcastAnswers';
import { canListen, hush, listen, micNotice, say } from '../data/podcastVoice';
import { findPodcastExcerpts, type PodcastExcerpt } from '../data/podcastQuestions';
import { citationSourceUrl } from '../data/sourcePassage';
import { podcastGoogleSearchUrl } from '../data/podcastWebSearch';
import type { StudyLectureChapter } from '../data/studyLecture';
import styles from './StudyPodcastPlayer.module.css';

export type PodcastSource = {
  chapters: readonly StudyLectureChapter[];
  active: number;
  truncated: boolean;
  resolveCitation?: (sourceStart: number, quote: string) => { href: string; label: string } | null;
  resolveTimestamp?: (sourceStart: number) => { href: string; label: string } | null;
};

type SourceAnswer = { exact: PodcastExcerpt[]; candidates: PodcastExcerpt[]; model?: LocalPodcastAnswer };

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
  const google = podcastGoogleSearchUrl(query);
  const sourceRequest = useRef<AbortController | undefined>(undefined);
  const [hearing, setHearing] = useState(false);
  const [micProblem, setMicProblem] = useState('');
  const stopListening = useRef<() => void>(() => {});
  useEffect(() => () => { sourceRequest.current?.abort(); stopListening.current(); hush(); }, []);

  function askByVoice() {
    hush();
    stopListening.current();
    setHearing(true);
    setMicProblem('');
    stopListening.current = listen(text => {
      setHearing(false);
      setQuestion(text.slice(0, 250));
      void ask(false, text.slice(0, 250), true);
    }, message => { setHearing(false); setMicProblem(message); });
  }

  async function ask(allowDownload = false, asked = question, aloud = false) {
    if (!asked.trim()) return;
    sourceRequest.current?.abort();
    const request = new AbortController();
    sourceRequest.current = request;
    const exact = findPodcastExcerpts(podcast.chapters, asked, podcast.active);
    const candidates = findPodcastExcerpts(podcast.chapters, asked, podcast.active, true);
    setResult({ exact, candidates });
    setBusy(true);
    const answer = await answerPodcastQuestion(asked, candidates.map(item => item.text),
      AbortSignal.any([request.signal, AbortSignal.timeout(allowDownload ? 180_000 : 35_000)]), allowDownload);
    if (request.signal.aborted) return;
    setResult({ exact, candidates, model: answer });
    setBusy(false);
    // A spoken question gets a spoken reply.
    if (aloud) say(answer.status === 'answer' ? answer.lines.map(line => line.answer).join(' ')
      : exact.length ? `Your source says: ${exact[0].text}` : 'I couldn’t find that in this lesson. Try a word used in the material.');
  }

  function citationLink(excerpt: PodcastExcerpt, quote = excerpt.text) {
    const offset = excerpt.sourceStart + Math.max(0, excerpt.text.indexOf(quote));
    if (podcast.resolveCitation) {
      const original = podcast.resolveCitation(offset, quote);
      return original && <a href={original.href} target="_blank" rel="noopener noreferrer">{original.label} (new tab)</a>;
    }
    const time = podcast.resolveTimestamp?.(offset);
    const href = citationSourceUrl(time?.href ?? source, offset, quote);
    return href && <a href={href} target="_blank" rel="noopener noreferrer">
      {time?.label ?? 'Open highlighted passage'} (new tab)
    </a>;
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
    {canListen() && <>
      <div className={styles.actions}>
        <button className="button" type="button" disabled={hearing} onClick={askByVoice}>{hearing ? 'Listening…' : 'Ask by talking'}</button>
      </div>
      <p className="muted small">{micNotice}</p>
    </>}
    {micProblem && <p className="error" role="alert">{micProblem}</p>}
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
            {citationLink(evidence, line.quote)}
          </li>;
        })}</ol>
      </>}
      {result && result.model?.status !== 'answer' && (result.exact.length ? <>
        <p><strong>What your source says</strong></p>
        <ol className={styles.matches}>{result.exact.map(excerpt => <li key={excerpt.sourceStart}>
          <strong>Chapter {excerpt.chapter + 1}: {excerpt.title}</strong>
          <blockquote>{excerpt.text}</blockquote>
          {citationLink(excerpt)}
        </li>)}</ol>
        {result.model?.status === 'not-enough' && <p className="muted small">These passages mention your terms but may not fully answer the question.</p>}
      </> : !busy && <p>No matching passage in this lesson. There isn’t enough matching source text to answer that. Try a term used in the material, or search the web separately.</p>)}
      {result && !busy && (result.model?.status === 'unavailable' || result.model?.status === 'error') &&
        <p className="muted small">A written answer wasn’t available from this browser’s on-device model. Any passages shown above are direct quotes.</p>}
      {result && !busy && result.model?.status === 'not-ready' && <>
        <p className="muted small">This browser can download a model to write answers on your device. A first download can take time.</p>
        <button className="button" type="button" onClick={() => void ask(true)}>Enable on-device answers</button>
      </>}
      {result && !podcast.resolveCitation && <a href={source} target="_blank" rel="noopener noreferrer">Open original source (new tab)</a>}
    </div>
    <details className={styles.web}>
      <summary>Search the web separately</summary>
      <p className="muted small">Open Google to check outside sources. Only what you type here goes to Google, not your lecture, notes, or original question.</p>
      <label htmlFor={searchId}>Public search terms</label>
      <input id={searchId} type="search" maxLength={160} value={query}
        onChange={event => setQuery(event.target.value)}
        placeholder="e.g., condensation and dew point" />
      <p>{google
        ? <a className="button" href={google} target="_blank" rel="noopener noreferrer">Search Google (new tab)</a>
        : <span className="muted small">Enter a topic to search Google.</span>}</p>
    </details>
    {actions && <div className={styles.actions}>{actions}</div>}
  </section>;
}
