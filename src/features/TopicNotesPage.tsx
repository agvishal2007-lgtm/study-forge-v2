import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { listNotes, noteLabel, saveNote } from '../data/notes';
import { getCourse, listTopics } from '../data/store';
import { buildTopicNoteBody, findTopicExcerpts, topicNoteSources, TOPIC_NOTE_SOURCE_LIMIT, type TopicExcerptGroup } from '../data/topicNotes';
import { useLive } from '../data/useLive';
import './TopicNotesPage.css';

function TopicNotes({ courseId }: { courseId: string }) {
  const navigate = useNavigate();
  const [refresh, setRefresh] = useState(0);
  const { data, loading, error } = useLive(() => Promise.all([getCourse(courseId), listTopics(courseId), listNotes()]), [courseId, refresh]);
  const [topicId, setTopicId] = useState('');
  const [focus, setFocus] = useState('');
  const [sources, setSources] = useState<string[]>([]);
  const [preview, setPreview] = useState<TopicExcerptGroup[] | null>(null);
  const previewVersions = useRef(new Map<string, number>());
  const [excerpts, setExcerpts] = useState<string[]>([]);
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const candidates = useMemo(() => topicNoteSources(data?.[2] ?? [], courseId), [data, courseId]);
  if (error) return <p className="page error" role="alert">Couldn’t load the course notes. Try opening this page again.</p>;
  if (!data) return <p className="page muted" role="status">{loading ? 'Loading course notes…' : 'No course notes found.'}</p>;
  const [course, topics, notes] = data;
  if (!course || course.status === 'trashed') return <div className="page"><h1>Course not found</h1><Link className="button" to="/courses">Back to courses</Link></div>;
  const selectedSources = sources.filter((id) => candidates.some((note) => note.id === id));
  const selectedTopic = topics.find((topic) => topic.id === topicId);
  const title = selectedTopic?.name ?? focus.trim();
  const chosenBody = buildTopicNoteBody(preview ?? [], excerpts);
  const resetPreview = () => { setPreview(null); setExcerpts([]); setSaveError(''); };

  function makePreview() {
    const matches = findTopicExcerpts(notes, courseId, selectedSources, title);
    previewVersions.current = new Map(notes.map((note) => [note.id, note.updatedAt]));
    setPreview(matches);
    setExcerpts(matches.flatMap((group) => group.excerpts.map((excerpt) => excerpt.id)));
    requestAnimationFrame(() => previewHeading.current?.focus());
  }

  async function save() {
    if (!title || !chosenBody || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError('');
    try {
      // Recheck the originals so a deleted, refiled, or revised source can’t slip through a stale preview.
      const [fresh, latestCourse] = await Promise.all([listNotes(), getCourse(courseId)]);
      const current = new Map(fresh.map((note) => [note.id, note]));
      const stale = (preview ?? []).some((group) => group.excerpts.some((item) => excerpts.includes(item.id))
        && (current.get(group.id)?.courseId !== courseId || current.get(group.id)?.updatedAt !== previewVersions.current.get(group.id)));
      const currentTopic = selectedTopic && (await listTopics(courseId)).find((topic) => topic.id === selectedTopic.id && topic.name === selectedTopic.name);
      if (!latestCourse || latestCourse.status === 'trashed' || stale || (topicId && !currentTopic)) {
        resetPreview();
        setRefresh((current) => current + 1);
        setSaveError('A source note or topic changed. Preview your excerpts again before saving.');
        return;
      }
      const id = crypto.randomUUID();
      await saveNote({ id, title, body: chosenBody, noteKind: 'topic-excerpts', courseId, topicId: currentTopic?.id ?? null, materialId: null }, null);
      navigate('/notes/' + id, { replace: true });
    } catch {
      setSaveError('The topic note couldn’t be saved. Your original notes haven’t changed. Try again.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="page topic-notes">
      <Link className="button" to={'/courses/' + encodeURIComponent(courseId)}>Back to {course.name}</Link>
      <h1>Make topic notes</h1>
      <p>Class notes capture one session. A topic note brings selected excerpts about one idea together across sessions. Your original notes stay as they are.</p>
      <section className="topic-notes-panel" aria-label="Topic and class notes">
        {topics.length > 0 && <label>Course topic
          <select value={topicId} disabled={saving} onChange={(event) => { setTopicId(event.target.value); resetPreview(); }}>
            <option value="">Enter a different topic</option>
            {topics.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
          </select>
        </label>}
        {!selectedTopic && <label>Topic or focus
          <input type="text" value={focus} maxLength={120} disabled={saving} placeholder="For example, a chapter or a week"
            onChange={(event) => { setFocus(event.target.value); resetPreview(); }} />
        </label>}
        {candidates.length > 0 ? <fieldset disabled={saving}>
          <legend>Choose class notes</legend>
          <p className="muted">{selectedSources.length} selected · Up to {TOPIC_NOTE_SOURCE_LIMIT} from {course.name}</p>
          <div className="topic-notes-list">
            {candidates.map((note) => {
              const checked = selectedSources.includes(note.id);
              return <label className="topic-notes-choice" key={note.id}>
                <input type="checkbox" checked={checked} disabled={!checked && selectedSources.length >= TOPIC_NOTE_SOURCE_LIMIT}
                  onChange={() => { setSources(checked ? selectedSources.filter((id) => id !== note.id) : [...selectedSources, note.id]); resetPreview(); }} />
                <span>{noteLabel(note)}</span>
              </label>;
            })}
          </div>
        </fieldset> : <p>No class notes with written content are saved for this course yet.</p>}
        <div className="row-actions">
          <button className="button primary" type="button" disabled={!title || !selectedSources.length || saving} onClick={makePreview}>Preview excerpts</button>
        </div>
        {saveError && <p className="error" role="alert">{saveError}</p>}
      </section>
      {preview && <section className="topic-notes-panel" aria-labelledby="topic-excerpts-heading">
        <h2 tabIndex={-1} ref={previewHeading} id="topic-excerpts-heading">Excerpts for {title}</h2>
        {preview.length === 0 ? <p>No excerpts matched this topic in the selected notes. Try a specific word that appears in your notes, or select a different class note.</p> : <>
          <p>Choose the passages to keep. These excerpts come from your notes, not generated explanations.</p>
          {preview.map((group) => <fieldset disabled={saving} key={group.id}>
            <legend>{group.title}</legend>
            <a className="button" href={'#' + group.source} target="_blank" rel="noopener noreferrer">Open source note (new tab)</a>
            {group.excerpts.map((excerpt) => <label className="topic-notes-choice" key={excerpt.id}>
              <input type="checkbox" checked={excerpts.includes(excerpt.id)}
                onChange={() => setExcerpts((current) => current.includes(excerpt.id) ? current.filter((id) => id !== excerpt.id) : [...current, excerpt.id])} />
              <span>{excerpt.text}</span>
            </label>)}
          </fieldset>)}
          <div className="row-actions">
            <button className="button primary" type="button" disabled={!chosenBody || saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save topic note'}</button>
          </div>
        </>}
      </section>}
    </div>
  );
}

export default function TopicNotesPage() {
  const [query] = useSearchParams();
  const courseId = query.get('course') ?? '';
  return courseId ? <TopicNotes key={courseId} courseId={courseId} /> : <div className="page">
    <h1>Make topic notes</h1>
    <div className="page-empty">
      <p>Open a course to make a topic note from its class notes.</p>
      <Link className="button" to="/courses">Go to courses</Link>
    </div>
  </div>;
}
