import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { buildStudyLecture, studyPodcastTurns, type StudyPodcastTurn } from '../data/studyLecture';
import type { PodcastTimestampResolver } from '../data/podcastTimestamps';
import { RecapAudioExport } from './RecapAudioExport';
import { PodcastQuestionPanel, type PodcastSource } from './PodcastQuestionPanel';
import { QuizDisclosure } from './PodcastQuiz';
import { quizQuestions } from './StudyPodcastPlayer';

type LectureProps = {
  title: string;
  text?: string;
  readSource?: () => Promise<string>;
  resolveTimestamp?: PodcastTimestampResolver;
  sourcePath: `/notes/${string}` | `/files/${string}`;
};

function speechParts(script: string): string[] {
  // Short utterances avoid long-text limits in some installed voices. Retain paragraph pauses.
  return script.split(/\n+/u).flatMap(paragraph => {
    const parts: string[] = [];
    let line = '';
    for (const word of paragraph.trim().split(/\s+/u).filter(Boolean)) {
      if (line && line.length + word.length > 220) { parts.push(line); line = ''; }
      line += line ? ' ' + word : word;
      if (line.length >= 90 && /[.!?]$/u.test(word)) { parts.push(line); line = ''; }
    }
    if (line) parts.push(line);
    return parts;
  });
}

function ChapterPlayback({ script }: { script: string }) {
  const speech = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
  const [mode, setMode] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [message, setMessage] = useState('');
  const index = useRef(0);
  const sequence = useRef(0);
  const ownsVoice = useRef(false);
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);
  const parts = useMemo(() => speechParts(script), [script]);

  function cancel() {
    sequence.current++;
    if (ownsVoice.current) speech?.cancel();
    ownsVoice.current = false;
    utterance.current = null;
  }
  useEffect(() => {
    speech?.getVoices();
    return () => {
      sequence.current++;
      if (ownsVoice.current) speech?.cancel();
      ownsVoice.current = false;
      utterance.current = null;
    };
  }, [speech]);

  function start() {
    if (!speech || typeof SpeechSynthesisUtterance === 'undefined') return;
    const english = speech.getVoices().filter(voice => voice.localService && /^en(?:[-_]|$)/i.test(voice.lang));
    const voice = english.find(voice => voice.default) ?? english[0];
    if (!voice) {
      setMessage('An installed English browser voice is needed for Play. You can still use the script or make an audio file.');
      return;
    }
    cancel();
    speech.cancel();
    const active = sequence.current;
    ownsVoice.current = true;
    setMode('playing');
    setMessage('Playing chapter.');
    const finish = (error?: string) => {
      if (active !== sequence.current) return;
      ownsVoice.current = false;
      utterance.current = null;
      index.current = 0;
      setMode('idle');
      setMessage(error || 'Chapter finished.');
    };
    const speak = () => {
      if (active !== sequence.current) return;
      if (index.current >= parts.length) { finish(); return; }
      const value = new SpeechSynthesisUtterance(parts[index.current]);
      utterance.current = value;
      value.voice = voice;
      value.onerror = event => finish(event.error === 'canceled' || event.error === 'interrupted'
        ? 'Chapter playback stopped.' : 'This browser voice couldn’t play the chapter. Try the script or audio export.');
      value.onend = () => {
        if (active !== sequence.current) return;
        index.current++;
        speak();
      };
      try { speech.speak(value); } catch { finish('This browser couldn’t start playback. Try the script or audio export.'); }
    };
    speak();
  }

  if (!speech || typeof SpeechSynthesisUtterance === 'undefined') {
    return <p className="muted small">Browser playback isn’t available. You can still use the script or make an audio file.</p>;
  }
  return (
    <>
      <div className="session-actions">
        {mode !== 'playing' && <button className="button" type="button" onClick={start}>{mode === 'paused' ? 'Resume chapter' : 'Play chapter'}</button>}
        {mode === 'playing' && <button className="button" type="button" onClick={() => {
          cancel();
          setMode('paused');
          setMessage('Paused. Resume picks up at the start of the current passage.');
        }}>Pause chapter</button>}
        {mode !== 'idle' && <button className="button quiet" type="button" onClick={() => {
          cancel();
          index.current = 0;
          setMode('idle');
          setMessage('Chapter stopped.');
        }}>Stop chapter</button>}
      </div>
      {message && <p role="status" className="muted small">{message}</p>}
    </>
  );
}

function useTextDownload(text: string) {
  const [download, setDownload] = useState<{ text: string; url: string } | null>(null);
  useEffect(() => {
    if (!text) { setDownload(null); return; }
    const made = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    setDownload({ text, url: made });
    return () => URL.revokeObjectURL(made);
  }, [text]);
  return download?.text === text ? download.url : '';
}

const podcastScript = (turns: StudyPodcastTurn[]) => turns.map(turn =>
  `${turn.speaker === 'host' ? 'Host' : 'Reader'}: ${turn.text}`
).join('\n\n');

export function StudyAudioLecture({ title, text, readSource, sourcePath, resolveTimestamp }: LectureProps) {
  const heading = useId();
  const generation = useRef(0);
  const [lesson, setLesson] = useState<ReturnType<typeof buildStudyLecture> | null>(null);
  const [active, setActive] = useState(0);
  const [podcast, setPodcast] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const chapter = lesson?.chapters[active];
  const turns = podcast && chapter ? studyPodcastTurns(chapter) : null;
  const podcastSource: PodcastSource | undefined = turns && lesson
    ? { chapters: lesson.chapters, active, truncated: lesson.truncated, resolveTimestamp } : undefined;
  const sourceUrl = new URL(window.location.pathname, window.location.origin);
  sourceUrl.hash = sourcePath;
  const attribution = `\n\nSource in Study Forge: ${sourceUrl.href}\n`;
  const fullDownload = useTextDownload(lesson ? podcast
    ? `${title} – Two-voice study podcast\n\n${lesson.chapters.map(item => `${item.title}\n\n${podcastScript(studyPodcastTurns(item))}`).join('\n\n')}${attribution}`
    : `${title} – In-depth audio lesson\n\n${lesson.script}${attribution}` : '');
  const chapterDownload = useTextDownload(chapter ? `${title} – ${chapter.title}\n\n${turns ? podcastScript(turns) : chapter.script}${attribution}` : '');
  useEffect(() => {
    setLesson(null);
    setBusy(false);
    setError('');
    setActive(0);
    setPodcast(false);
    return () => { generation.current++; };
  }, [sourcePath, text]);

  if (!text?.trim() && !readSource) return null;
  async function preview() {
    const running = ++generation.current;
    setBusy(true);
    setError('');
    setActive(0);
    try {
      const result = buildStudyLecture(text ?? await readSource?.() ?? '');
      if (running !== generation.current) return;
      if (!result.chapters.length) setError('No readable source text was found. For a scan or image, paste readable text into a note first.');
      else setLesson(result);
    } catch (problem) {
      if (running === generation.current) setError(problem instanceof Error ? problem.message : 'This source could not be opened.');
    } finally { if (running === generation.current) setBusy(false); }
  }
  const chapterNumber = String(active + 1).padStart(2, '0');
  return (
    <section className="file-notes" aria-labelledby={heading} data-testid="study-audio-lecture">
      <h2 id={heading}>In-depth audio lesson</h2>
      <p className="muted small">Work through the source in order, with guiding questions, examples found in the material, and practice prompts. This is a source-based lecture, not a generated explanation or a short recap.</p>
      {!lesson && <button className="button" type="button" disabled={busy} onClick={() => void preview()}>{busy ? 'Reading source…' : 'Preview audio lesson'}</button>}
      {error && <p className="error" role="alert">{error}</p>}
      {lesson && chapter && <>
        <p>{lesson.chapters.length} {lesson.chapters.length === 1 ? 'chapter' : 'chapters'} in this preview.</p>
        {lesson.truncated && <p className="notice">{lesson.notice ?? 'This source is longer than one lesson can cover. Use another section of the source for the remaining material.'}</p>}
        <label>Choose a chapter
          <select value={active} onChange={event => setActive(Number(event.target.value))}>
            {lesson.chapters.map((item, index) => <option key={item.id} value={index}>{index + 1}. {item.title}</option>)}
          </select>
        </label>
        <div className="session-actions">
          <button className="button quiet" type="button" disabled={active === 0} onClick={() => setActive(active - 1)}>Previous chapter</button>
          <button className="button quiet" type="button" disabled={active + 1 >= lesson.chapters.length} onClick={() => setActive(active + 1)}>Next chapter</button>
        </div>
        <label>Listening format
          <select value={podcast ? 'podcast' : 'lesson'} onChange={event => setPodcast(event.target.value === 'podcast')}>
            <option value="lesson">Guided lesson</option>
            <option value="podcast">Two-voice study podcast</option>
          </select>
        </label>
        <article key={chapter.id} aria-label={`Chapter ${active + 1}: ${chapter.title}`} data-testid="audio-lesson-chapter">
          <h3>{chapter.title}</h3>
          <p><strong>Listen for:</strong> {chapter.guideQuestion}</p>
          <details>
            <summary>Read the chapter script</summary>
            {turns
              ? <div className="transcript-body">{turns.map((turn, index) =>
                <p key={index}><strong>{turn.speaker === 'host' ? 'Host' : 'Reader'}: </strong>{turn.text}</p>)}</div>
              : <div className="transcript-body">{chapter.script}</div>}
          </details>
          {chapter.examples.length > 0 && <details>
            <summary>Examples from the source ({chapter.examples.length})</summary>
            <ul>{chapter.examples.map((example, index) => <li key={index}>{example}</li>)}</ul>
          </details>}
          <p><strong>Practice:</strong> {chapter.practicePrompt}</p>
          {turns
            ? <p className="muted small">The host asks study questions and the reader reads the source. Make the two-voice audio below to listen, pause to ask about the source, or download the chapter.</p>
            : <ChapterPlayback script={chapter.script} />}
          <RecapAudioExport key={podcast ? 'podcast' : 'lesson'} script={chapter.script} source={sourceUrl.href}
            lessonChapter={chapterNumber} podcastTurns={turns ?? undefined}
            podcastSource={podcastSource} />
          {podcastSource && <QuizDisclosure key={chapter.id} label="Quiz me on this chapter (no audio needed)"
            questions={quizQuestions(podcastSource)} />}
          {podcastSource && <PreviewPodcastQuestions podcast={podcastSource} source={sourceUrl.href} />}
        </article>
        <div className="session-actions">
          {chapterDownload && <a className="button" href={chapterDownload} download={`study-forge-${podcast ? 'podcast' : 'lesson'}-chapter-${chapterNumber}.txt`}>Download this chapter’s script (.txt)</a>}
          {fullDownload && <a className="button" href={fullDownload} download={podcast ? 'study-forge-study-podcast.txt' : 'study-forge-audio-lesson.txt'}>{podcast ? 'Download the whole podcast script (.txt)' : 'Download the whole lesson script (.txt)'}</a>}
        </div>
        <p className="muted small">Make an audio file for listening away from this tab. Browser playback may stop when your phone locks.</p>
        <button className="text-button" type="button" onClick={() => { generation.current++; setLesson(null); setActive(0); }}>Close audio lesson</button>
      </>}
    </section>
  );
}

function PreviewPodcastQuestions({ podcast, source }: { podcast: PodcastSource; source: string }) {
  const [open, setOpen] = useState(false);
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Ask a question before making audio</summary>
    {open && <PodcastQuestionPanel podcast={podcast} source={source} />}
  </details>;
}
