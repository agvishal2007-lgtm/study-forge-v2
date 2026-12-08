import { useState } from 'react';
import { Link } from 'react-router-dom';
import { kindOf } from '../data/format';
import { canReadStudyFile } from '../data/materialStudySource';
import { noteLabel } from '../data/notes';
import { listMaterials } from '../data/store';
import { listTranscripts } from '../data/transcripts';
import type { Course, Note } from '../data/types';
import { useLive } from '../data/useLive';
import './StudyNotesSourcePicker.css';

type Props = { notes: Note[]; courses: Course[] };
type Source = { label: string; key: string; to: string; needsTranscript?: boolean };
const importer = (source: Record<string, string>) => '/cards/import?' + new URLSearchParams({
  reading: '1', output: 'notes', ...source,
}).toString();

export function StudyNotesSourcePicker(props: Props) {
  const [visited, setVisited] = useState(false);
  return (
    <details className="study-notes-picker" onToggle={event => { if (event.currentTarget.open) setVisited(true); }}>
      <summary>Make notes from class material</summary>
      {visited && <StudyNotesSources {...props} />}
    </details>
  );
}

function StudyNotesSources({ notes, courses }: Props) {
  const [selected, setSelected] = useState('');
  const { data, error } = useLive(async () => {
    const [materials, transcripts] = await Promise.all([listMaterials(), listTranscripts()]);
    const ready = new Set(transcripts.filter(item => item.text.trim()).map(item => item.materialId));
    return { materials: materials.filter(material => material.kind === 'upload'), ready };
  });
  const courseSuffix = (id: string | null) => {
    const name = courses.find(course => course.id === id)?.name;
    return name ? ` · ${name}` : '';
  };
  const annotated = data?.materials.map(material => {
    const kind = kindOf(material);
    const recording = kind === 'audio' || kind === 'video';
    return { material, recording, ready: recording && data.ready.has(material.id),
      label: material.name + courseSuffix(material.courseId), key: 'file:' + material.id };
  }) ?? [];
  const groups: { title: string; sources: Source[] }[] = [
    { title: 'Recorded lectures with transcripts', sources: annotated.filter(m => m.ready).map(({ material, key, label }) => ({
      key, label, to: importer({ material: material.id, transcript: '1' }),
    })) },
    { title: 'Readings and slides in Library', sources: annotated.filter(m => !m.recording && canReadStudyFile(m.material)).map(({ material, key, label }) => ({
      key, label, to: importer({ material: material.id }),
    })) },
    { title: 'Saved class notes', sources: notes.filter(note => !note.lectureMark && note.body.trim()).map(note => ({
      key: 'note:' + note.id, label: noteLabel(note) + courseSuffix(note.courseId), to: importer({ note: note.id }),
    })) },
    { title: 'Recordings that still need transcripts', sources: annotated.filter(m => m.recording && !m.ready).map(({ material, key, label }) => ({
      key, label, to: '/files/' + encodeURIComponent(material.id) + '?transcript=show', needsTranscript: true,
    })) },
  ];
  const all = groups.flatMap(group => group.sources);
  const source = all.find(item => item.key === selected);
  return (
    <div className="study-notes-picker-content">
      <p className="muted">Start from a recording, a reading, slides, or notes you’ve already saved. Preview the new notes before saving; the original stays unchanged.</p>
      {error && <p className="error" role="alert">Saved sources couldn’t be loaded. {error.message}</p>}
      {!data && !error && <p className="muted" role="status">Finding your saved sources…</p>}
      {all.length > 0 && <>
        <label>Saved source
          <select aria-label="Saved source" value={source?.key ?? ''} onChange={event => setSelected(event.target.value)}>
            <option value="">Choose a source</option>
            {groups.filter(group => group.sources.length > 0).map(group => <optgroup key={group.title} label={group.title}>
              {group.sources.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
            </optgroup>)}
          </select>
        </label>
        {source && <p className="study-notes-source-action">
          <Link className="button primary" to={source.to}>{source.needsTranscript ? 'Open recording to make a transcript' : 'Preview new notes'}</Link>
        </p>}
      </>}
      {data && all.length === 0 && <p className="muted">Nothing to choose yet. Add a reading to Library, record a lecture, or start with a passage below.</p>}
      <Link to={importer({})}>Paste an excerpt or upload a readable file</Link>
    </div>
  );
}
