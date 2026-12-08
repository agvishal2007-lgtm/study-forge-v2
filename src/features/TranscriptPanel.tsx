import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { materialStudyPath } from '../data/materialStudySource';
import { StudyRecap } from '../components/StudyRecap';
import { deleteTranscript, getTranscript, saveTranscript } from '../data/transcripts';
import { TRANSCRIBE_MODEL, TranscribeError, transcribe, type TranscribeProgress } from '../data/transcribe';
import type { Material } from '../data/types';
import { useLive } from '../data/useLive';
import { isDeviceOnly } from '../data/schoolLevel';
import { getDisplayPrefs } from '../data/displayPrefs';

const STAGE_WORDS: Record<TranscribeProgress['stage'], string> = {
  preparing: 'Getting the sound ready',
  downloading: 'Downloading the speech model (first time only)',
  listening: 'Listening to your recording',
};

export function TranscriptPanel({ material, blob }: { material: Material; blob: Blob | null }) {
  const { data: transcript, loading } = useLive(() => getTranscript(material.id), [material.id]);
  const [progress, setProgress] = useState<TranscribeProgress | null>(null);
  const [problem, setProblem] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copied, setCopied] = useState(false);
  const active = useRef(false);
  const startedOnce = useRef(false);
  useEffect(() => () => { active.current = false; }, []);

  const run = () => {
    if (!blob || active.current) return;
    active.current = true;
    setProblem('');
    setProgress({ stage: 'preparing', percent: 0 });
    transcribe(blob, (next) => { if (active.current) setProgress(next); }, () => active.current)
      .then(async ({ text, segments }) => {
        if (!active.current) return;
        if (!text) {
          setProblem('No words were found in this recording.');
          return;
        }
        await saveTranscript(material.id, text, TRANSCRIBE_MODEL, segments);
      })
      .catch((error: unknown) => {
        if (active.current) setProblem(error instanceof TranscribeError ? error.message : `The transcript couldn't be made. ${(error as Error).message}`);
      })
      .finally(() => { active.current = false; setProgress(null); });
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

  return (
    <section className="file-notes transcript-panel" aria-labelledby="transcript-heading" data-testid="transcript-panel">
      <h2 id="transcript-heading">Transcript</h2>
      {!loading && !transcript && !working && !blob && <p className="muted small">Restore the recording to this device to make a transcript.</p>}
      {!loading && !transcript && !working && blob && (
        <div className="notice">
          <p>Turn this recording into text you can read and search. It happens on your device, so nothing is uploaded. The first time, it downloads a speech model, which needs internet. It can be slow on long recordings, and it's rougher than paid tools, especially with background noise.</p>
          {isDeviceOnly() && (
            <p data-testid="transcript-device-only">
              <strong>One thing to know:</strong> your school setting keeps everything on this device, and your
              recording still never leaves it — it is turned into text here, not sent anywhere. But downloading
              the speech software the first time does reach the internet, the same as opening any website does.
              If you would rather nothing reached out at all, don't make a transcript.
            </p>
          )}
          <button className="button primary" onClick={run} data-testid="make-transcript">Make a transcript</button>
        </div>
      )}
      {working && (
        <div className="backup-progress" role="status" data-testid="transcript-progress">
          <p>{STAGE_WORDS[progress.stage]}{progress.stage !== 'preparing' ? `, ${progress.percent}%` : '…'}</p>
          <div className="meter"><span style={{ width: `${progress.stage === 'preparing' ? 5 : progress.percent}%` }} /></div>
          <p className="row-actions"><button className="button" onClick={() => { active.current = false; setProgress(null); }}>Stop</button></p>
        </div>
      )}
      {problem && <p className="error" role="alert" data-testid="transcript-problem">{problem}</p>}
      {transcript && !working && (
        <div data-testid="transcript-text">
          <p className="muted file-meta">This transcript is searchable. It was made on your device and can have mistakes, so check anything important against the recording.</p>
          {transcript.segments?.length
            ? <p className="muted small">The timed version, with your notes, is shown under Notes at moments above.</p>
            : <div className="transcript-body">{transcript.text}</div>}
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
            {blob && <button className="button" onClick={run}>Make it again</button>}
            {transcript.text.trim() && material.status !== 'trashed' && <Link className="button" to={materialStudyPath(material.id, true)}>Make study materials from transcript</Link>}
            <button className="text-button danger-text" onClick={() => setConfirmDelete(true)}>Delete transcript</button>
          </div>
          <StudyRecap key={material.id} title={material.name} text={transcript.text} sourcePath={`/files/${encodeURIComponent(material.id)}`} />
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
