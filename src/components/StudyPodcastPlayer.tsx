import { useEffect, useMemo, useRef, useState } from 'react';
import { buildQuizQuestions } from '../data/podcastQuiz';
import { PodcastQuiz } from './PodcastQuiz';
import { PodcastQuestionPanel, type PodcastSource } from './PodcastQuestionPanel';
import styles from './StudyPodcastPlayer.module.css';

export type { PodcastSource } from './PodcastQuestionPanel';

export function StudyPodcastPlayer({ url, source, podcast }: { url: string; source: string; podcast: PodcastSource }) {
  const audio = useRef<HTMLAudioElement>(null);
  const askButton = useRef<HTMLButtonElement>(null);
  const asking = useRef(false);
  const restoreFocus = useRef(false);
  const [pausedAt, setPausedAt] = useState<number | null>(null);
  const [playbackIssue, setPlaybackIssue] = useState('');
  const [mode, setMode] = useState<'ask' | 'quiz'>('ask');
  const [finished, setFinished] = useState(false);
  const questions = useMemo(() => quizQuestions(podcast), [podcast.chapters, podcast.active]);

  useEffect(() => {
    if (pausedAt === null && restoreFocus.current) {
      restoreFocus.current = false;
      askButton.current?.focus();
    }
  }, [pausedAt]);

  function open(next: 'ask' | 'quiz') {
    const player = audio.current;
    if (!player) return;
    asking.current = true;
    setMode(next);
    setFinished(next === 'quiz' && player.ended);
    player.pause();
    setPausedAt(player.currentTime);
    setPlaybackIssue('');
  }

  function closeQuestion(resume: boolean) {
    const player = audio.current;
    const time = pausedAt;
    asking.current = false;
    restoreFocus.current = true;
    setPausedAt(null);
    if (!player || time === null) return;
    // After the last word there is nothing to resume.
    if (finished) return;
    // Keep the same media element and blob URL; never regenerate or restart on a question.
    player.currentTime = time;
    if (!resume) { player.pause(); return; }
    void player.play().catch(() => setPlaybackIssue('Playback couldn’t resume automatically. Press Play in the audio player to continue.'));
  }

  return <>
    <audio aria-label="Generated study audio" ref={audio} controls={pausedAt === null} preload="metadata" src={url}
      onPlay={event => { if (asking.current) event.currentTarget.pause(); }}
      onEnded={() => { if (!asking.current && questions.length) open('quiz'); }} />
    <div className={styles.tools} hidden={pausedAt !== null}>
      <button ref={askButton} className="button" type="button" aria-expanded={pausedAt !== null} onClick={() => open('ask')}>Pause and ask about the source</button>
      <button className="button" type="button" onClick={() => open('quiz')}>Pause and quiz me</button>
      {questions.length > 0 && <p className="muted small">When the audio ends, the host quizzes you.</p>}
    </div>
    {pausedAt !== null && mode === 'ask' && <PodcastQuestionPanel podcast={podcast} source={source} paused actions={<>
      <button className="button" type="button" onClick={() => closeQuestion(true)}>Resume podcast</button>
      <button className="button quiet" type="button" onClick={() => closeQuestion(false)}>Close and stay paused</button>
    </>} />}
    {pausedAt !== null && mode === 'quiz' && <PodcastQuiz questions={questions} actions={finished
      ? <button className="button quiet" type="button" onClick={() => closeQuestion(false)}>Close quiz</button>
      : <>
        <button className="button" type="button" onClick={() => closeQuestion(true)}>Resume podcast</button>
        <button className="button quiet" type="button" onClick={() => closeQuestion(false)}>Close and stay paused</button>
      </>} />}
    {playbackIssue && <p role="status" className="muted small">{playbackIssue}</p>}
  </>;
}

/** One chapter gets a few questions; a mixed episode gets one from each source, up to five. */
export function quizQuestions(podcast: PodcastSource) {
  const current = podcast.chapters[podcast.active];
  return current ? buildQuizQuestions([current], 3) : buildQuizQuestions(podcast.chapters, 5);
}
