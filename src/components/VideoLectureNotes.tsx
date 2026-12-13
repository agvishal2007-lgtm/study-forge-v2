import { schoolWords } from '../data/schoolLevel';
import { useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatStamp } from '../data/momentRules';
import { saveNote } from '../data/notes';
import type { Course } from '../data/types';
import { parseVideoSource, parseVideoTime, readVideoNote, videoMomentLine, videoMomentUrl, videoNoteBody, videoNotesMarkdown } from '../data/videoNotes';

export function NewVideoLectureNote({ courses }: { courses: Pick<Course, 'id' | 'name'>[] }) {
  const navigate = useNavigate();
  const [link, setLink] = useState('');
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [course, setCourse] = useState('');
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const parsed = parseVideoSource(link);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending.current) return;
    setProblem('');
    if (!parsed) return setProblem('Use a YouTube video link or a public Vimeo link. Vimeo links that need a private access code are not supported.');
    const at = time.trim() ? parseVideoTime(time) : parsed.seconds;
    if (at === null) return setProblem('Enter a time like 12:34 or 1:02:30.');
    if (!note.trim()) return setProblem('Write a note for this moment.');
    pending.current = true;
    setSaving(true);
    try {
      const id = crypto.randomUUID();
      await saveNote({ id, title: title.trim() || `${parsed.provider} lecture notes`,
        body: videoNoteBody(parsed, at, note), courseId: courses.some(item => item.id === course) ? course : null,
        topicId: null, materialId: null }, null);
      navigate(`/notes/${id}`);
    } catch {
      setProblem('The note couldn’t be saved. Your text is still here.');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };
  return (
    <details className="lecture-section-review" data-testid="new-video-lecture-note">
      <summary>Take notes from a video link</summary>
      <p className="muted small">Save a timestamp from YouTube or public Vimeo. Study Forge doesn’t load the video or fetch its transcript. You open it on the video site when you’re ready.</p>
      <form className="video-lecture-form" onSubmit={event => void submit(event)}>
        <label>Video link<input type="url" value={link} onChange={event => setLink(event.target.value)} placeholder="https://…" maxLength={2048} required /></label>
        <div className="inline-form">
          <label>Lecture title<input value={title} onChange={event => setTitle(event.target.value)} maxLength={160} /></label>
          <label>Timestamp<input value={time} onChange={event => setTime(event.target.value)} placeholder={parsed ? formatStamp(parsed.seconds * 1000) : '12:34'} maxLength={12} /></label>
          {courses.length > 0 && <label>{schoolWords().Course}
            <select value={course} onChange={event => setCourse(event.target.value)}>
              <option value="">No {schoolWords().course}</option>
              {courses.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
            </select>
          </label>}
        </div>
        {parsed && <p className="muted small">Leave the timestamp blank to use {formatStamp(parsed.seconds * 1000)} from the link.</p>}
        <label>Note for this moment<textarea rows={3} value={note} onChange={event => setNote(event.target.value)} maxLength={1000} required /></label>
        {problem && <p className="error" role="alert">{problem}</p>}
        <button className="button primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save video note'}</button>
      </form>
    </details>
  );
}

export function VideoLectureTimeline({ title, body, onAppend }: { title: string; body: string; onAppend: (line: string) => void }) {
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState('');
  const video = readVideoNote(body);
  if (!video) return null;
  const add = (event: FormEvent) => {
    event.preventDefault();
    const at = parseVideoTime(time);
    if (at === null) return setProblem('Enter a time like 12:34 or 1:02:30.');
    if (!note.trim()) return setProblem('Write a note for this moment.');
    onAppend(videoMomentLine(at, note));
    setTime('');
    setNote('');
    setProblem('');
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([videoNotesMarkdown(title, body)], { type: 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'study-forge-video-notes.md';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <section className="lecture-section-review" data-testid="video-lecture-timeline" aria-label="Video moments">
      <h2 className="small-heading">Video moments</h2>
      <div className="row-actions video-lecture-tools">
        <a href={videoMomentUrl(video.source, 0)} target="_blank" rel="noopener noreferrer">Open video on {video.source.provider}</a>
        <button type="button" className="button quiet" onClick={download}>Download notes (.md)</button>
      </div>
      <ol className="plain-list video-lecture-moments">
        {video.moments.map(mark => <li key={mark.index}>
          <a href={videoMomentUrl(video.source, mark.seconds)} target="_blank" rel="noopener noreferrer" aria-label={`Open video at ${formatStamp(mark.seconds * 1000)}`}>{formatStamp(mark.seconds * 1000)}</a>
          <span>{mark.text}</span>
        </li>)}
      </ol>
      <form className="video-lecture-form" onSubmit={add}>
        <label>Timestamp for another moment<input value={time} onChange={event => setTime(event.target.value)} placeholder="12:34" maxLength={12} required /></label>
        <label>Note for another moment<textarea rows={2} value={note} onChange={event => setNote(event.target.value)} maxLength={1000} required /></label>
        {problem && <p className="error" role="alert">{problem}</p>}
        <button className="button" type="submit">Add video moment</button>
      </form>
    </section>
  );
}
