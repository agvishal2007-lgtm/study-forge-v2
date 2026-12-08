import { useEffect, useRef, useState } from 'react';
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
    {pausedAt !== null && <PodcastQuestionPanel podcast={podcast} source={source} paused actions={<>
      <button className="button" type="button" onClick={() => closeQuestion(true)}>Resume podcast</button>
      <button className="button quiet" type="button" onClick={() => closeQuestion(false)}>Close and stay paused</button>
    </>} />}
    {playbackIssue && <p role="status" className="muted small">{playbackIssue}</p>}
  </>;
}
