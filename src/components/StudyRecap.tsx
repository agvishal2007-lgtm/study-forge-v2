import { useEffect, useId, useRef, useState } from 'react';
import { ReadAloud } from './ReadAloud';
import { RecapAudioExport } from './RecapAudioExport';
import { StudyAudioLecture } from './StudyAudioLecture';
import type { PodcastTimestampResolver } from '../data/podcastTimestamps';
import { recapPoints, recapScript } from '../data/studyRecap';

export function StudyRecap({ title, text, readSource, sourcePath, resolveTimestamp }: {
  title: string;
  text?: string;
  readSource?: () => Promise<string>;
  resolveTimestamp?: PodcastTimestampResolver;
  sourcePath: `/notes/${string}` | `/files/${string}`;
}) {
  const heading = useId();
  const run = useRef(0);
  const [draft, setDraft] = useState<ReturnType<typeof recapPoints> | null>(null);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [recall, setRecall] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [downloadUrl, setDownloadUrl] = useState('');
  useEffect(() => {
    setDraft(null);
    setExcluded([]);
    setBusy(false);
    setProblem('');
    return () => { run.current++; };
  }, [sourcePath, text]);
  const script = recapScript(title, draft?.points.filter(point => !excluded.includes(point)) ?? [], recall);
  const source = new URL(window.location.pathname, window.location.origin);
  source.hash = sourcePath;
  const sourceUrl = source.href;
  useEffect(() => {
    if (!script) { setDownloadUrl(''); return; }
    // No query string, account identifier, or clipboard content is added.
    const url = URL.createObjectURL(new Blob([`${script}\n\nSource in Study Forge: ${sourceUrl}\n`], { type:'text/plain;charset=utf-8' }));
    setDownloadUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [script, sourceUrl]);
  if (!text?.trim() && !readSource) return null;
  const preview = async () => {
    const active = ++run.current;
    setBusy(true);
    setProblem('');
    setDraft(null);
    setExcluded([]);
    try {
      const result = recapPoints(text ?? await readSource?.() ?? '');
      if (active !== run.current) return;
      if (!result.points.length) setProblem('There was not enough readable text for a recap. For a scanned reading, copy a short passage into a note first.');
      else setDraft(result);
    } catch (error) {
      if (active === run.current) setProblem(error instanceof Error ? error.message : 'This reading could not be opened.');
    } finally { if (active === run.current) setBusy(false); }
  };
  return (
    <>
    <section className="file-notes" aria-labelledby={heading} data-testid="study-recap">
      <h2 id={heading}>Study audio recap</h2>
      <p className="muted small">Review a few excerpts from this source and an optional recall prompt. Nothing is uploaded or added to your notes.</p>
      {!draft && <button className="button" type="button" disabled={busy} onClick={() => void preview()}>{busy ? 'Reading source…' : 'Preview recap'}</button>}
      {problem && <p className="error" role="alert">{problem}</p>}
      {draft && <>
        <fieldset>
          <legend>Excerpts to include</legend>
          {draft.limited && <p className="muted small">This preview uses the first 60,000 characters of the source.</p>}
          {draft.points.map(point => <label key={point} className="check-label">
            <input type="checkbox" checked={!excluded.includes(point)} onChange={(event) => {
              setExcluded(current => event.target.checked ? current.filter(other => point !== other) : [...current, point]);
            }} /> <span>{point}</span>
          </label>)}
        </fieldset>
        <label className="check-label"><input type="checkbox" checked={recall} onChange={(event) => setRecall(event.target.checked)} /> Include a recall prompt</label>
        {script && <>
          <details><summary>Read the recap script</summary><div className="transcript-body">{script}</div></details>
          <div className="session-actions">
            <ReadAloud text={script} startLabel="Play recap" stopLabel="Stop recap" showUnavailable />
            {downloadUrl && <a className="button" href={downloadUrl} download="study-forge-recap.txt">Download recap script (.txt)</a>}
          </div>
          <RecapAudioExport key={script} script={script} source={sourceUrl} />
          <p className="muted small">Browser playback needs an installed voice and may stop when your phone locks. Choose audio export below for a separate file.</p>
        </>}
        {!script && <p className="muted small">Choose an excerpt to play the recap.</p>}
        <button className="text-button" type="button" onClick={() => { setDraft(null); setExcluded([]); }}>Close recap</button>
      </>}
    </section>
    <StudyAudioLecture title={title} text={text} readSource={readSource} sourcePath={sourcePath} resolveTimestamp={resolveTimestamp} />
    </>
  );
}
