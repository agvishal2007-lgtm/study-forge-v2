import { Link } from 'react-router-dom';
import { useState } from 'react';
import { NewNoteButton, NoteList } from '../components/NoteList';
import { NoteTemplatePicker } from '../components/NoteTemplatePicker';
import { NewVideoLectureNote } from '../components/VideoLectureNotes';
import { StudyNotesSourcePicker } from '../components/StudyNotesSourcePicker';
import { listNotes, noteLabel } from '../data/notes';
import { listAllCourses } from '../data/store';
import { useLive } from '../data/useLive';

export function NotesPage() {
  const [query, setQuery] = useState('');
  const { data, error } = useLive(async () => {
    const [notes, courses] = await Promise.all([listNotes(), listAllCourses()]);
    return { notes, courses };
  });
  const search = query.trim().toLowerCase();
  const shown = data?.notes.filter((note) => `${noteLabel(note)}\n${note.body}`.toLowerCase().includes(search)) ?? [];
  return (
    <div className="page">
      <header className="workspace-page-head">
        <div>
          <span className="workspace-eyebrow">Learn and capture</span>
          <h1>Notes</h1>
          <p className="muted">Write, find, and study from your notes across all courses.</p>
        </div>
        <div className="row-actions">
          <div data-tour="new-note" className="tour-inline"><NewNoteButton primary /></div>
          <NoteTemplatePicker />
        </div>
      </header>
      {error && <p className="error" role="alert">Your notes couldn't be loaded. {error.message}</p>}
      {data && data.notes.length > 0 && (
        <label className="workspace-search">Search your notes<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      )}
      {data && (shown.length > 0
        ? <NoteList notes={shown} courses={data.courses} />
        : <p className="workspace-empty">{data.notes.length ? 'No notes match that search.' : 'No notes yet. Your notes will appear here.'}</p>)}
      {/* Your notes come first; the writing and study tools follow them. */}
      <StudyNotesSourcePicker notes={data?.notes ?? []} courses={data?.courses ?? []} />
      <NewVideoLectureNote courses={data?.courses ?? []} />
      <nav className="workspace-tools" aria-label="Writing and study tools">
        <Link className="button" to="/study/create">Create from study materials</Link>
        <Link className="button" to="/notes/combine">Combine notes</Link>
        <Link className="button" to="/notes/draft-review">Review a draft</Link>
        <Link className="button" to="/notes/citations">Citation generator</Link>
        <Link className="button" to="/cards/import">Make flashcards from an outline</Link>
      </nav>
    </div>
  );
}
