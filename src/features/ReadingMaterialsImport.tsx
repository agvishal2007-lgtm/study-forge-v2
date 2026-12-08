import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BulkPaste } from '../components/BulkPaste';
import { beginExam } from '../data/exams';
import { getMaterialStudySource } from '../data/materialStudySource';
import type { Note } from '../data/types';
import { saveImportedCards } from '../data/flashcards';
import { getNote, saveNote } from '../data/notes';
import { saveReadingQuiz } from '../data/practice';
import { parseReadingCards, READING_MAX, safeReadingSource, savedFileSource, savedNoteSource } from '../data/readingCards';
import { draftReadingQuiz, draftStudyNote, readingReference, writeStudyNote, type StudyLine } from '../data/readingMaterials';
import { useSchoolWords } from '../data/schoolLevel';
import { listAllCourses } from '../data/store';
import { useLive } from '../data/useLive';

const SETTINGS = {
  cards: { title: 'Make flashcards from a reading', label: 'Deck title', summary: 'Preview cards from this reading', noun: 'card', plural: 'cards', back: '/cards' },
  notes: { title: 'Make study notes from a reading', label: 'Note title', summary: 'Preview study notes from this reading', noun: 'excerpt', plural: 'excerpts', back: '/notes' },
  exam: { title: 'Make a timed practice test from this note', label: 'Test title', summary: 'Preview the practice test', noun: 'question', plural: 'questions', back: '/exams' },
  quiz: { title: 'Make a practice quiz from a reading', label: 'Quiz title', summary: 'Preview quiz questions from this reading', noun: 'question', plural: 'questions', back: '/practice' },
};
type Output = keyof typeof SETTINGS;
type ImportEntry =
  | { output: 'cards'; row: ReturnType<typeof parseReadingCards>['items'][number] }
  | { output: 'notes'; row: StudyLine }
  | { output: 'quiz' | 'exam'; row: ReturnType<typeof draftReadingQuiz>['items'][number] };

interface Props { initial: string | null; suggestedCourse: string; noteId: string | null; materialId: string | null; useTranscript: boolean }
type SavedSource = Pick<Note, 'id' | 'title' | 'body' | 'courseId' | 'topicId' | 'materialId' | 'updatedAt'> & {
  studySourceKind?: 'transcript' | 'slides' | 'file'; notice?: string;
};
export function ReadingMaterialsImport({ initial, suggestedCourse, noteId, materialId, useTranscript }: Props) {
  const notePath = savedNoteSource(`/notes/${noteId ?? ''}`);
  const filePath = savedFileSource(`/files/${materialId ?? ''}`);
  const sourcePath = noteId ? notePath : filePath;
  const { data: result, error } = useLive(async () => {
    let saved: SavedSource | undefined;
    if (noteId && notePath) saved = await getNote(notePath.slice('/notes/'.length));
    if (!noteId && filePath) saved = await getMaterialStudySource(filePath.slice('/files/'.length), useTranscript);
    return { saved };
  }, [noteId, notePath, filePath, useTranscript]);
  if (!noteId && !materialId) return <ImportDraft initial={initial} suggestedCourse={suggestedCourse} />;
  if (error) return <div className="page"><h1>This source couldn’t be read</h1><p className="error" role="alert">{error.message}</p><Link to={sourcePath || (noteId ? '/notes' : '/library')}>Back to source</Link></div>;
  if (!result) return <p className="page muted" role="status">Reading the saved source…</p>;
  if (!result.saved) return <div className="page"><h1>This source couldn’t be opened</h1><Link to={noteId ? '/notes' : '/library'}>Go back</Link></div>;
  return <ImportDraft key={`${sourcePath}:${result.saved.updatedAt}`} initial={initial} suggestedCourse={result.saved.courseId ?? ''} saved={result.saved} sourcePath={sourcePath} />;
}

function ImportDraft({ initial, suggestedCourse, saved, sourcePath = '' }: Pick<Props, 'initial' | 'suggestedCourse'> & { saved?: SavedSource; sourcePath?: string }) {
  const words = useSchoolWords();
  const navigate = useNavigate();
  const [output, setOutput] = useState<Output>(initial === 'notes' || initial === 'quiz' || (saved && initial === 'exam') ? initial : 'cards');
  const [name, setName] = useState('');
  const [minutes, setMinutes] = useState('30');
  const [course, setCourse] = useState(suggestedCourse);
  const [link, setLink] = useState('');
  const [sourceName, setSourceName] = useState('');
  const { data: courses, error } = useLive(listAllCourses);
  const config = SETTINGS[output];
  if (error) return <p className="page error" role="alert">{error.message}</p>;
  if (!courses) return <p className="page muted">Loading…</p>;
  const courseId = courses.some((entry) => entry.id === course) ? course : null;
  const source = sourcePath || (output === 'cards' ? safeReadingSource(link) : readingReference(link, sourceName));
  const sourceTitle = saved?.title.trim() || 'Untitled source';
  const title = name.trim() || (saved ? `${sourceTitle} · ${{ cards: 'Flashcards', notes: 'Study guide', quiz: 'Practice quiz', exam: 'Practice test' }[output]}` : '');
  const topicId = courseId === saved?.courseId ? saved?.topicId ?? null : null;
  const materialId = courseId === saved?.courseId ? saved?.materialId ?? null : null;
  const sourceKind = saved?.studySourceKind === 'transcript' ? 'this transcript'
    : saved?.studySourceKind === 'slides' ? 'this slideshow' : sourcePath.startsWith('/files/') ? 'this file' : 'this note';
  const heading = saved ? config.title.replace(/a reading|this note/, sourceKind) : config.title;
  const summary = saved ? config.summary.replace('this reading', sourceKind) : config.summary;
  const parse = (text: string): { items: ImportEntry[]; skipped: string[] } => {
    if (output === 'cards') {
      const outline = parseReadingCards(text);
      const found = saved && !outline.items.length ? parseReadingCards(text.replace(/^#{1,6}\s.*$/gm, '')) : outline;
      return { ...found, items: found.items.map((row) => ({ output: 'cards', row })) };
    }
    if (output === 'notes') {
      const found = draftStudyNote(text);
      return { ...found, items: found.items.map((row) => ({ output: 'notes', row })) };
    }
    const outline = draftReadingQuiz(text);
    const found = saved && !outline.items.length ? draftReadingQuiz(text.replace(/^#{1,6}\s.*$/gm, '')) : outline;
    return { ...found, items: found.items.map((row) => ({ output, row })) };
  };
  return (
    <div className="page">
      <Link to={sourcePath || config.back}>Back</Link>
      <h1>{heading}</h1>
      {sourcePath && <p>Source: <Link to={sourcePath}>{sourceTitle}</Link>. The original stays unchanged.</p>}
      {saved?.notice && <p className="notice">{saved.notice}</p>}
      <label>What do you want to make?
        <select value={output} onChange={(event) => setOutput(event.target.value as Output)}>
          <option value="cards">Flashcards</option>
          <option value="notes">Study notes</option>
          <option value="quiz">Practice quiz</option>
          {saved && <option value="exam">Timed practice test</option>}
        </select>
      </label>
      {!saved && <label>Reading source (HTTPS link)
        <input type="url" value={link} maxLength={2048} onChange={(event) => setLink(event.target.value)} />
        <small>The importer never opens the site. A saved link keeps the page address without query parameters or fragments.</small>
      </label>}
      {!saved && output !== 'cards' && <label>Source name if there’s no link
        <input value={sourceName} maxLength={180} onChange={(event) => setSourceName(event.target.value)} placeholder="Book, chapter, or file name" />
      </label>}
      <BulkPaste<ImportEntry>
        noun={config.noun} plural={config.plural} testId="outline-import" summary={summary} savedSource={Boolean(saved)} initialText={saved?.body ?? ''}
        controls={<div className="inline-form">
          <label>{config.label}<input value={name} maxLength={180} placeholder={saved ? title : undefined} onChange={(event) => setName(event.target.value)} /></label>
          <label>File under<select aria-label="File under" value={courseId ?? ''} onChange={(event) => setCourse(event.target.value)}>
            <option value="">No {words.course}</option>
            {courses.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select></label>
          {output === 'exam' && <label>Time limit<select value={minutes} onChange={(event) => setMinutes(event.target.value)}>
            <option value="">No time limit</option>
            {[15, 30, 45, 60, 90, 120].map((value) => <option key={value} value={value}>{value} minutes</option>)}
          </select></label>}
        </div>}
        instructions={`${saved ? 'Review what was drafted from your saved source below.' : 'Copy the passage or choose a file.'} ${output === 'notes' ? 'Notes pull out up to 24 excerpts and preserve headings without inventing a summary.' : output === 'quiz' || output === 'exam' ? 'Make up to 24 typed-answer questions. Review the answers before saving.' : 'Study Forge makes fill-in-the-blank cards with answers copied from the source.'} The importer uses at most ${READING_MAX.toLocaleString()} characters.`}
        example={'## How irrigation helped\nEarly farmers used irrigation to carry water to their communities.'}
        formatHint=" Try a complete sentence or a shorter passage."
        parse={parse}
        describe={(entry) => {
          if (entry.output === 'notes') return entry.row.heading ? `${entry.row.heading} — ${entry.row.text}` : entry.row.text;
          if (entry.output === 'quiz' || entry.output === 'exam') return `${entry.row.prompt} — Answer: ${entry.row.modelAnswer}`;
          if (entry.output !== 'cards') return '';
          return `${entry.row.front} → ${entry.row.back}`;
        }}
        previewAll blocked={!title || !source}
        buttonLabel={output === 'exam' ? 'Save and start exam' : output === 'notes' ? 'Save study note' : output === 'quiz' ? 'Save practice quiz' : undefined}
        onAdd={async (entries) => {
          if (output === 'notes') {
            const id = crypto.randomUUID();
            const body = writeStudyNote(entries.flatMap((entry) => entry.output === 'notes' ? [entry.row] : []), source);
            await saveNote({ id, title, body, courseId, topicId, materialId }, null);
            navigate(`/notes/${id}`);
          } else if (output === 'quiz') {
            const set = await saveReadingQuiz(title, courseId, source, entries.flatMap((entry) => entry.output === 'quiz' ? [entry.row] : []));
            navigate(`/practice/${set.id}`);
          } else if (output === 'exam') {
            const questions = entries.flatMap((entry) => entry.output === 'exam' ? [{
              ...entry.row, options: [], correctOption: null, explanation: '',
            }] : []);
            const startedAt = Date.now();
            const durationMinutes = Number(minutes) || null;
            await beginExam({
              id: crypto.randomUUID(), name: title, courseId, durationMinutes, startedAt,
              endsAt: durationMinutes ? startedAt + durationMinutes * 60_000 : null,
              questionIds: questions.map(() => crypto.randomUUID()), answers: {}, position: 0,
            }, questions, source);
            navigate('/exams/run');
          } else {
            const id = await saveImportedCards(title, courseId, entries.flatMap((entry) => entry.output === 'cards' ? [entry.row] : []), undefined, source);
            navigate(`/cards/${id}`);
          }
        }}
      />
    </div>
  );
}
