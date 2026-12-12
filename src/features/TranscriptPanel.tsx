import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { materialStudyPath } from '../data/materialStudySource';
import { podcastTimestampResolver } from '../data/podcastTimestamps';
import { PassageReader } from '../components/PassageReader';
import { StudyRecap } from '../components/StudyRecap';
import { CitedSourcePassage } from '../components/CitedSourcePassage';
import { addPastedTranscript, deleteTranscript, getTranscript, saveTranscript } from '../data/transcripts';
import { TRANSCRIBE_MODEL, TranscribeError, transcribe, type TranscribeProgress } from '../data/transcribe';
import type { Material, Transcript } from '../data/types';
import { completeTimedPassages, downloadTranscript, exportName, transcriptFile, transcriptPrintText, type Format } from '../data/transcriptExport';
import './TranscriptExport.css';
import { useLive } from '../data/useLive';
import { isDeviceOnly } from '../data/schoolLevel';
import { getDisplayPrefs } from '../data/displayPrefs';

const STAGE_WORDS: Record<TranscribeProgress['stage'], string> = {
  preparing: 'Getting the sound ready',
  downloading: 'Downloading the speech model (first time only)',
  listening: 'Listening to your recording',
};

function TranscriptExport({ title, transcript }: { title: string; transcript: Transcript }) {
  const [selected, setSelected] = useState<Format>('txt');
  const [problem, setProblem] = useState('');
  const [working, setWorking] = useState(false);
  const timed = Boolean(completeTimedPassages(transcript));
  const format = selected === 'vtt' && !timed ? 'txt' : selected;
  const print = () => {
    const paper = document.createElement('article');
    paper.className = 'transcript-print';
    const heading = document.createElement('h1');
    heading.textContent = title;
    const text = document.createElement('p');
    text.textContent = transcriptPrintText(transcript);
    paper.append(heading, text);
    document.body.append(paper);
    const cleanup = () => { paper.remove(); window.removeEventListener('afterprint', cleanup); };
    window.addEventListener('afterprint', cleanup, { once: true });
    try { window.print(); } catch (error) { cleanup(); throw error; }
    // Some browsers don't dispatch afterprint when a print dialog is dismissed.
    window.setTimeout(cleanup, 60_000);
  };
  const save = async () => {
    setProblem('');
    setWorking(true);
    try {
      if (format === 'pdf') print();
      else downloadTranscript(await transcriptFile(title, transcript, format), exportName(title, format));
    } catch {
      setProblem("The transcript couldn't be exported. Try another format.");
    } finally { setWorking(false); }
  };
  return <div className="transcript-export">
    <div className="transcript-export-controls">
      <label>Export format
        <select value={format} onChange={e => setSelected(e.target.value as Format)}>
          <option value="txt">Text (.txt)</option>
          <option value="docx">Word (.docx)</option>
          <option value="md">Markdown (.md)</option>
          <option value="pdf">PDF (Print / Save as PDF)</option>
          {timed && <option value="vtt">Captions (.vtt)</option>}
        </select>
      </label>
      <button type="button" className="button" disabled={working} onClick={() => void save()}>
        {format === 'pdf' ? 'Print / Save as PDF' : 'Download transcript'}
      </button>
    </div>
    <p className="muted small">Export the full saved transcript, then attach the file to a chat if you choose. Nothing is shared automatically.</p>
    {format === 'pdf' && <p className="muted small">Use your browser’s print dialog to save as PDF.</p>}
    {problem && <p role="alert" className="error">{problem}</p>}
  </div>;
}

export function TranscriptPanel({ material, blob, show = false, citation }: { material: Material; blob: Blob | null; show?: boolean; citation?: string }) {
  const navigate = useNavigate();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!show || !heading.current) return;
    heading.current.focus({ preventScroll: true });
    heading.current.scrollIntoView({ block: 'start' });
  }, [show]);
  const { data: transcript, loading } = useLive(() => getTranscript(material.id), [material.id]);
  const [progress, setProgress] = useState<TranscribeProgress | null>(null);
  const [problem, setProblem] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pastedText, setPastedText] = useState('');
  const [savingPaste, setSavingPaste] = useState(false);
  const active = useRef<symbol | null>(null);
  const startedOnce = useRef(false);
  useEffect(() => () => { active.current = null; }, []);

  const run = (draftNotes = false) => {
    if (!blob || active.current || savingPaste || (transcript?.model === 'pasted')) return;
    const token = Symbol();
    active.current = token;
    const stillActive = () => active.current === token;
    setProblem('');
    setProgress({ stage: 'preparing', percent: 0 });
    transcribe(blob, (next) => { if (stillActive()) setProgress(next); }, stillActive)
      .then(async ({ text, segments }) => {
        if (!stillActive()) return;
        if (!text) {
          setProblem('No words were found in this recording.');
          return;
        }
        await saveTranscript(material.id, text, TRANSCRIBE_MODEL, segments);
        if (draftNotes && stillActive()) navigate(materialStudyPath(material.id, true, undefined, 'notes'));
      })
      .catch((error: unknown) => {
        if (stillActive()) setProblem(error instanceof TranscribeError ? error.message : `The transcript couldn't be made. ${(error as Error).message}`);
      })
      .finally(() => { if (stillActive()) { active.current = null; setProgress(null); } });
  };

  /*
   * Starting one by itself, when the student has asked for that in Settings.
   *
   * Only once, and only when there is nothing already: a transcript runs a speech model on the
   * device, which is slow and warms a phone up, so it must never quietly run twice. Off by default
   * for the same reason — nobody should pay that cost without choosing to.
   */
  useEffect(() => {
    if (!blob || startedOnce.current || loading || transcript || progress) return;
    if (getDisplayPrefs().autoTranscript !== 'on') return;
    startedOnce.current = true;
    run();
    // run is stable for this panel, and this must fire once per recording rather than on each change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blob, loading, transcript]);

  const working = progress !== null;
  const savePasted = async () => {
    if (active.current || savingPaste || transcript) return;
    startedOnce.current = true;
    setSavingPaste(true);
    setProblem('');
    try {
      await addPastedTranscript(material.id, pastedText);
      setPastedText('');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'The transcript couldn’t be saved.');
    } finally {
      setSavingPaste(false);
    }
  };

  return (
    <section className="file-notes transcript-panel" aria-labelledby="transcript-heading" data-testid="transcript-panel">
      <h2 id="transcript-heading" ref={heading} tabIndex={-1}>{transcript ? 'Transcript tools' : 'Transcript setup'}</h2>
      {!loading && !transcript && !working && !blob && <p className="muted small">Restore the recording to this device to make a transcript.</p>}
      {!loading && !transcript && !working && blob && (
        <div className="notice">
          <p>Turn this recording into text you can read and search. The speech model runs on your device, so your audio isn’t sent to a speech service. If you sign in, saved transcript text can sync across devices. The first time, it downloads a speech model, which needs internet. It can be slow on long recordings, and it's rougher than paid tools, especially with background noise.</p>
          {isDeviceOnly() && (
            <p data-testid="transcript-device-only">
              <strong>One thing to know:</strong> your school setting keeps everything on this device, and your
              recording still never leaves it — it is turned into text here, not sent anywhere. But downloading
              the speech software the first time does reach the internet, the same as opening any website does.
              If you would rather nothing reached out at all, don't make a transcript.
            </p>
          )}
          <div className="row-actions">
            <button className="button primary" onClick={() => run()} disabled={savingPaste} data-testid="make-transcript">Make a transcript</button>
            {material.status !== 'trashed' && <button className="button" onClick={() => run(true)} disabled={savingPaste}>Transcribe and draft notes</button>}
          </div>
        </div>
      )}
      {working && (
        <div className="backup-progress" role="status" data-testid="transcript-progress">
          <p>{STAGE_WORDS[progress.stage]}{progress.stage !== 'preparing' ? `, ${progress.percent}%` : '…'}</p>
          <div className="meter"><span style={{ width: `${progress.stage === 'preparing' ? 5 : progress.percent}%` }} /></div>
          <p className="row-actions"><button className="button" onClick={() => { active.current = null; setProgress(null); }}>Stop</button></p>
        </div>
      )}
      {problem && <p className="error" role="alert" data-testid="transcript-problem">{problem}</p>}
      {!loading && !transcript && !working && material.status !== 'trashed' && (
        <details className="notice">
          <summary>Paste a transcript you already have</summary>
          <p className="muted small">Use text from captions, an instructor, or another tool. It stays attached to this recording, but pasted text doesn’t have clickable timestamps.</p>
          <form className="stack-form" onSubmit={event => { event.preventDefault(); void savePasted(); }}>
            <label>Transcript text<textarea rows={6} value={pastedText} disabled={savingPaste} onChange={event => setPastedText(event.target.value)} /></label>
            <p className="row-actions"><button type="submit" className="button" disabled={savingPaste || !pastedText.trim()}>{savingPaste ? 'Saving…' : 'Save pasted transcript'}</button></p>
          </form>
        </details>
      )}
      {transcript && !working && (
        <div data-testid="transcript-text">
          {citation && <CitedSourcePassage token={citation} text={transcript.text} autoFocus={false} />}
          <p className="muted file-meta">{transcript.model === 'pasted'
            ? 'This pasted transcript is searchable. It has no clickable timestamps.'
            : 'This transcript is searchable. It was made on your device and can have mistakes, so check anything important against the recording.'}</p>
          {transcript.segments?.length
            ? <p className="muted small">The timed version, with your notes, is shown under Notes at moments above.</p>
            : <div className="transcript-body">{transcript.text}</div>}
          {transcript.text.trim() && <TranscriptExport title={material.name} transcript={transcript} />}
          <div className="row-actions">
            <button className="button" onClick={async () => {
              try {
                await navigator.clipboard.writeText(transcript.text);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              } catch {
                setProblem('Copying failed. You can select the text instead.');
              }
            }}>{copied ? 'Copied' : 'Copy'}</button>
            {blob && transcript.model !== 'pasted' && <button className="button" onClick={() => run()}>Make it again</button>}
            {transcript.text.trim() && material.status !== 'trashed' && <>
              <Link className="button primary" to={materialStudyPath(material.id, true, undefined, 'notes')}>Draft notes from transcript</Link>
              <Link className="button" to={materialStudyPath(material.id, true)}>Make study materials from transcript</Link>
            </>}
            <button className="text-button danger-text" onClick={() => setConfirmDelete(true)}>Delete transcript</button>
          </div>
          {material.status !== 'trashed' && <PassageReader key={transcript.updatedAt}
            read={async () => transcript.text}
            sourcePath={`/files/${encodeURIComponent(material.id)}?transcript=show`}
            locate={offset => {
              const resolver = podcastTimestampResolver(transcript.text, transcript.segments ?? [], material.id, window.location.href);
              const timed = resolver?.(offset);
              return timed ? new URL(timed.href).hash.slice(1) + '&transcript=show' : null;
            }} />}
          <StudyRecap key={`${material.id}:${transcript.updatedAt}`} title={material.name} text={transcript.text} sourcePath={`/files/${encodeURIComponent(material.id)}?transcript=show`}
            resolveTimestamp={podcastTimestampResolver(transcript.text, transcript.segments ?? [], material.id, new URL(window.location.pathname, window.location.origin).href)} />
          {confirmDelete && (
            <div className="notice" role="alertdialog" aria-label="Delete transcript">
              <p>Delete this transcript? The recording is kept.</p>
              <div className="row-actions">
                <button className="button danger" onClick={async () => { setConfirmDelete(false); await deleteTranscript(material.id); }}>Delete transcript</button>
                <button className="button" onClick={() => setConfirmDelete(false)}>Cancel</button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
