import { useEffect, useId, useRef, useState } from 'react';
import { findPodcastExcerpts, type PodcastExcerpt } from '../data/podcastQuestions';
import type { StudyLectureChapter } from '../data/studyLecture';
import styles from './StudyPodcastPlayer.module.css';

export type PodcastSource = {
  chapters: readonly StudyLectureChapter[];
  active: number;
  truncated: boolean;
};

export function StudyPodcastPlayer({ url, source, podcast }: { url: string; source: string; podcast: PodcastSource }) {
  const audio = useRef<HTMLAudioElement>(null);
  const askButton = useRef<HTMLButtonElement>(null);
  const asking = useRef(false);
  const restoreFocus = useRef(false);
  const heading = useId();
  const questionId = useId();
  const [pausedAt, setPausedAt] = useState<number | null>(null);
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState<PodcastExcerpt[] | null>(null);
  const [playbackIssue, setPlaybackIssue] = useState('');

  useEffect(() => {
    if (pausedAt === null && restoreFocus.current) {
      restoreFocus.current = false;
      askButton.current?.focus();
    }
  }, [pausedAt]);

  function openQuestion() {
    const player = audio.current;
    if (!player) return;
    asking.current = true;
    player.pause();
    setPausedAt(player.currentTime);
    setPlaybackIssue('');
    setQuestion('');
    setResult(null);
  }

  function closeQuestion(resume: boolean) {
    const player = audio.current;
    const time = pausedAt;
    asking.current = false;
    restoreFocus.current = true;
    setPausedAt(null);
    if (!player || time === null) return;
    // Keep the same media element and blob URL; never regenerate or restart on a question.
    player.currentTime = time;
    if (!resume) { player.pause(); return; }
    void player.play().catch(() => setPlaybackIssue('Playback couldn’t resume automatically. Press Play in the audio player to continue.'));
  }

  return <>
    <audio aria-label="Generated study audio" ref={audio} controls={pausedAt === null} preload="metadata" src={url}
      onPlay={event => { if (asking.current) event.currentTarget.pause(); }} />
    <div className={styles.tools} hidden={pausedAt !== null}>
      <button ref={askButton} className="button" type="button" aria-expanded={pausedAt !== null} onClick={openQuestion}>Pause and ask about the source</button>
    </div>
    {pausedAt !== null && <section className={styles.panel} aria-labelledby={heading}>
      <h4 id={heading}>Ask about the source</h4>
      <p className="muted small">The podcast is paused. This searches the saved passages in this lesson{podcast.truncated ? ', not the rest of the original source' : ''}. It shows original excerpts, not AI-generated answers.</p>
      <form onSubmit={event => {
        event.preventDefault();
        if (question.trim()) setResult(findPodcastExcerpts(podcast.chapters, question, podcast.active));
      }}>
        <label htmlFor={questionId}>Your question</label>
        <input id={questionId} autoFocus type="text" maxLength={250} value={question}
          onChange={event => { setQuestion(event.target.value); setResult(null); }}
          placeholder="Use a specific term from the source" />
        <button className="button" type="submit" disabled={!question.trim()}>Find passages</button>
      </form>
      <div aria-live="polite">
        {result && (result.length > 0 ? <>
          <p>Matching passages from the saved source:</p>
          <ol className={styles.matches}>{result.map(excerpt => <li key={excerpt.sourceStart}>
            <strong>Chapter {excerpt.chapter + 1}: {excerpt.title}</strong>
            <blockquote>{excerpt.text}</blockquote>
          </li>)}</ol>
          <a href={source} target="_blank" rel="noopener noreferrer">Open original source (new tab)</a>
        </> : <p>No matching passage in this lesson. There isn’t enough matching source text to answer that. Try a key term used in your material or <a href={source} target="_blank" rel="noopener noreferrer">open the original source (new tab)</a>.</p>)}
      </div>
      <div className={styles.actions}>
        <button className="button" type="button" onClick={() => closeQuestion(true)}>Resume podcast</button>
        <button className="button quiet" type="button" onClick={() => closeQuestion(false)}>Close and stay paused</button>
      </div>
    </section>}
    {playbackIssue && <p role="status" className="muted small">{playbackIssue}</p>}
  </>;
}
