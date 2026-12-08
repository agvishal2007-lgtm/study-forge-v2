import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BulkPaste } from '../components/BulkPaste';
import { saveImportedCards } from '../data/flashcards';
import { saveNote } from '../data/notes';
import { saveReadingQuiz } from '../data/practice';
import { parseReadingCards, READING_MAX, safeReadingSource } from '../data/readingCards';
import { draftReadingQuiz, draftStudyNote, readingReference, writeStudyNote, type StudyLine } from '../data/readingMaterials';
import { useSchoolWords } from '../data/schoolLevel';
import { listAllCourses } from '../data/store';
import { useLive } from '../data/useLive';

const SETTINGS = {
  cards: { title: 'Make flashcards from a reading', label: 'Deck title', summary: 'Preview cards from this reading', noun: 'card', plural: 'cards', back: '/cards' },
  notes: { title: 'Make study notes from a reading', label: 'Note title', summary: 'Preview study notes from this reading', noun: 'excerpt', plural: 'excerpts', back: '/notes' },
  quiz: { title: 'Make a practice quiz from a reading', label: 'Quiz title', summary: 'Preview quiz questions from this reading', noun: 'question', plural: 'questions', back: '/practice' },
};
type Output = keyof typeof SETTINGS;
type ImportEntry =
  | { output: 'cards'; row: ReturnType<typeof parseReadingCards>['items'][number] }
  | { output: 'notes'; row: StudyLine }
  | { output: 'quiz'; row: ReturnType<typeof draftReadingQuiz>['items'][number] };

export function ReadingMaterialsImport({ initial, suggestedCourse }: { initial: string | null; suggestedCourse: string }) {
  const words = useSchoolWords();
  const navigate = useNavigate();
  const [output, setOutput] = useState<Output>(initial === 'notes' || initial === 'quiz' ? initial : 'cards');
  const [name, setName] = useState('');
  const [course, setCourse] = useState(suggestedCourse);
  const [link, setLink] = useState('');
  const [sourceName, setSourceName] = useState('');
  const { data: courses, error } = useLive(listAllCourses);
  const config = SETTINGS[output];
  if (error) return <p className="page error" role="alert">{error.message}</p>;
  if (!courses) return <p className="page muted">Loading…</p>;
  const courseId = courses.some((entry) => entry.id === course) ? course : null;
  const source = output === 'cards' ? safeReadingSource(link) : readingReference(link, sourceName);
  const parse = (text: string): { items: ImportEntry[]; skipped: string[] } => {
    if (output === 'cards') {
      const found = parseReadingCards(text);
      return { ...found, items: found.items.map((row) => ({ output: 'cards', row })) };
    }
    if (output === 'notes') {
      const found = draftStudyNote(text);
      return { ...found, items: found.items.map((row) => ({ output: 'notes', row })) };
    }
    const found = draftReadingQuiz(text);
    return { ...found, items: found.items.map((row) => ({ output: 'quiz', row })) };
  };
  return (
    <div className="page">
      <Link to={config.back}>Back</Link>
      <h1>{config.title}</h1>
      <label>What do you want to make?
        <select value={output} onChange={(event) => setOutput(event.target.value as Output)}>
          <option value="cards">Flashcards</option>
          <option value="notes">Study notes</option>
          <option value="quiz">Practice quiz</option>
        </select>
      </label>
      <label>Reading source (HTTPS link)
        <input type="url" value={link} maxLength={2048} onChange={(event) => setLink(event.target.value)} />
        <small>The importer never opens the site. A saved link keeps the page address without query parameters or fragments.</small>
      </label>
      {output !== 'cards' && <label>Source name if there’s no link
        <input value={sourceName} maxLength={180} onChange={(event) => setSourceName(event.target.value)} placeholder="Book, chapter, or file name" />
      </label>}
      <BulkPaste<ImportEntry>
        noun={config.noun} plural={config.plural} testId="outline-import" summary={config.summary}
        controls={<div className="inline-form">
          <label>{config.label}<input value={name} maxLength={180} onChange={(event) => setName(event.target.value)} /></label>
          <label>File under<select aria-label="File under" value={courseId ?? ''} onChange={(event) => setCourse(event.target.value)}>
            <option value="">No {words.course}</option>
            {courses.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select></label>
        </div>}
        instructions={`Copy the passage or choose a file. ${output === 'notes' ? 'Notes pull out up to 24 excerpts and preserve headings without inventing a summary.' : output === 'quiz' ? 'Make up to 24 typed-answer questions for Practice. Review the answers before saving.' : 'Study Forge makes fill-in-the-blank cards with answers copied from your reading.'} The importer uses at most ${READING_MAX.toLocaleString()} characters.`}
        example={'## How irrigation helped\nEarly farmers used irrigation to carry water to their communities.'}
        formatHint=" Try a complete sentence or a shorter passage."
        parse={parse}
        describe={(entry) => {
          if (entry.output === 'notes') return entry.row.heading ? `${entry.row.heading} — ${entry.row.text}` : entry.row.text;
          if (entry.output === 'quiz') return `${entry.row.prompt} — Answer: ${entry.row.modelAnswer}`;
          return `${entry.row.front} → ${entry.row.back}`;
        }}
        previewAll blocked={!name.trim() || !source}
        buttonLabel={output === 'notes' ? 'Save study note' : output === 'quiz' ? 'Save practice quiz' : undefined}
        onAdd={async (entries) => {
          if (output === 'notes') {
            const id = crypto.randomUUID();
            const body = writeStudyNote(entries.flatMap((entry) => entry.output === 'notes' ? [entry.row] : []), source);
            await saveNote({ id, title: name.trim(), body, courseId, topicId: null, materialId: null }, null);
            navigate(`/notes/${id}`);
          } else if (output === 'quiz') {
            const set = await saveReadingQuiz(name, courseId, source, entries.flatMap((entry) => entry.output === 'quiz' ? [entry.row] : []));
            navigate(`/practice/${set.id}`);
          } else {
            const id = await saveImportedCards(name, courseId, entries.flatMap((entry) => entry.output === 'cards' ? [entry.row] : []), undefined, source);
            navigate(`/cards/${id}`);
          }
        }}
      />
    </div>
  );
}
