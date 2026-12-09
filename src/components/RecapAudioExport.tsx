import { useEffect, useRef, useState } from 'react';
import type { StudyPodcastTurn } from '../data/studyLecture';
import { StudyPodcastPlayer, type PodcastSource } from './StudyPodcastPlayer';

type Progress = { stage: 'render'; current: number; total: number } | { stage: 'done'; file: Blob } | { stage: 'error' };

export function RecapAudioExport({ script, source, lessonChapter, podcastTurns, podcastSource, mixedPodcast = false }: { script: string; source: string; lessonChapter?: string; podcastTurns?: StudyPodcastTurn[]; podcastSource?: PodcastSource; mixedPodcast?: boolean }) {
  const content = lessonChapter ? 'this source-based chapter' : 'your selected excerpts';
  const playback = mixedPodcast ? 'the episode script above' : podcastTurns ? 'the chapter script' : lessonChapter ? 'Play chapter in this tab' : 'Play recap in this tab';
  const worker = useRef<Worker | null>(null);
  const timing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentUrl = useRef('');
  const [url, setUrl] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState('');
  const stop = () => {
    worker.current?.terminate();
    worker.current = null;
    if (timing.current !== null) clearTimeout(timing.current);
    timing.current = null;
  };
  useEffect(() => () => {
    stop();
    if (currentUrl.current) URL.revokeObjectURL(currentUrl.current);
  }, []);

  function makeAudio() {
    if (worker.current) return;
    setBusy('Preparing the voice model…');
    setProblem('');
    try {
      const active = new Worker(new URL('../data/recapVoiceWorker.ts', import.meta.url), { type:'module' });
      worker.current = active;
      const fail = () => {
        if (worker.current !== active) return;
        stop();
        setBusy('');
        setProblem(`This device could not make an audio file. Try again on Wi-Fi or a computer, or use ${playback}.`);
      };
      timing.current = setTimeout(fail, 5 * 60_000);
      active.onerror = fail;
      active.onmessage = ({ data: result }: MessageEvent<Progress>) => {
        if (worker.current !== active) return;
        if (result.stage === 'error') { fail(); return; }
        if (result.stage === 'render') {
          setBusy(`Making audio, part ${result.current} of ${result.total}…`);
          return;
        }
        const made = URL.createObjectURL(result.file);
        if (currentUrl.current) URL.revokeObjectURL(currentUrl.current);
        currentUrl.current = made;
        setUrl(made);
        stop();
        setBusy('');
      };
      active.postMessage({ script, source, turns: podcastTurns, mixed: mixedPodcast, assets: new URL('./study-voice/', window.location.href).href });
    } catch {
      stop();
      setBusy('');
      setProblem('This browser could not start audio export. You can still play or download the script.');
    }
  }
  return (
    <details>
      <summary>{mixedPodcast ? 'Make mixed-source podcast audio' : podcastTurns ? 'Make two-voice podcast audio for offline listening' : lessonChapter ? 'Make a chapter audio file for offline listening' : 'Make an audio file for offline listening'}</summary>
      <p className="muted small">The first use downloads an English voice model (about 115 MB including its player), so use Wi-Fi. The voice reads {content} on this device; your study text is not sent to a generation server. It may be slow on a phone.</p>
      {!url && !busy && <button type="button" className="button" onClick={makeAudio}>{podcastTurns ? 'Make podcast audio file' : lessonChapter ? 'Make chapter audio file' : 'Make audio file'}</button>}
      {busy && <div className="row-actions"><p role="status">{busy}</p><button type="button" className="button" onClick={() => { stop(); setBusy(''); }}>Cancel audio export</button></div>}
      {problem && <p className="error" role="alert">{problem}</p>}
      {url && <div data-testid="recap-audio-file">
        {podcastSource ? <StudyPodcastPlayer url={url} source={source} podcast={podcastSource} />
          : <audio aria-label="Generated study audio" controls preload="metadata" src={url} />}
        <p><a className="button" href={url} download={mixedPodcast ? 'study-forge-mixed-source-podcast.wav' : podcastTurns ? `study-forge-podcast-chapter-${lessonChapter}.wav` : lessonChapter ? `study-forge-lesson-chapter-${lessonChapter}.wav` : 'study-forge-recap.wav'}>{podcastTurns ? 'Download podcast audio (.wav)' : lessonChapter ? 'Download chapter audio (.wav)' : 'Download audio (.wav)'}</a></p>
        <p className="muted small">On iPhone, save it to Files and open it in your usual audio player. Playback while locked depends on that player.</p>
      </div>}
    </details>
  );
}
