import { byMoment, formatStamp, headingLabel, type MomentNote } from '../data/momentRules';

export function LectureOutline({ notes, onJump }: { notes: MomentNote[]; onJump: (note: MomentNote) => void }) {
  const chapters = byMoment(notes.filter(note => note.lectureMark === 'heading'));
  if (!chapters.length) return null;
  return (
    <nav className="lecture-outline" aria-label="Lecture outline" data-testid="lecture-outline">
      <h3 className="small-heading">Lecture outline</h3>
      <ol className="plain-list">
        {chapters.map(note => <li key={note.id}><button type="button" className="text-button" onClick={() => onJump(note)}>
          <span className="lecture-outline-time">{formatStamp(note.atMs)}</span> {headingLabel(note)}
        </button></li>)}
      </ol>
    </nav>
  );
}
