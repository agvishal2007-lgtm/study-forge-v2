import { useSchoolWords } from '../data/schoolLevel';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BulkPaste } from '../components/BulkPaste';
import { beginExam } from '../data/exams';
import { listDecks, saveImportedCards } from '../data/flashcards';
import { importLesson } from '../data/guided';
import { getNote } from '../data/notes';
import { parseReadingCards, savedNoteSource } from '../data/readingCards';
import { parseQuestions } from '../data/pasteRules';
import { listAllCourses } from '../data/store';
import { parseLesson, parseOutlineCards } from '../data/studyImports';
import { useLive } from '../data/useLive';
import { ReadingMaterialsImport } from './ReadingMaterialsImport';

type ImportMode = 'cards' | 'lesson' | 'exam';

export function StudyImportPage({ mode }: { mode: ImportMode }) {
  const [params] = useSearchParams();
  if (mode === 'cards' && params.get('reading') === '1') return <ReadingMaterialsImport key={`${params.get('note') ?? ''}:${params.get('material') ?? ''}:${params.get('transcript') ?? ''}:${params.get('section') ?? ''}`} noteId={params.get('note')} materialId={params.get('material')} useTranscript={params.get('transcript') === '1'} sectionId={params.get('section')} initial={params.get('output')} suggestedCourse={params.get('course') ?? ''} />;
  return <PlainStudyImportPage mode={mode} />;
}

function PlainStudyImportPage({ mode }: { mode: ImportMode }) {
  const words = useSchoolWords();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const noteId = params.get('note');
  const [name, setName] = useState('');
  const [course, setCourse] = useState<string>();
  const [deck, setDeck] = useState(params.get('deck') ?? '');
  const [minutes, setMinutes] = useState('30');
  const { data, error } = useLive(async () => {
    const [courses, decks, note] = await Promise.all([listAllCourses(), listDecks(), noteId ? getNote(noteId) : Promise.resolve(undefined)]);
    return { courses, decks, note };
  }, [noteId]);
  const noteSource = savedNoteSource(`/notes/${noteId ?? ''}`);
  const back = mode === 'cards' ? (noteSource || '/cards') : mode === 'lesson' ? '/study' : '/exams';
  const heading = mode === 'cards' ? 'Make flashcards from notes' : mode === 'lesson' ? 'Import a lesson' : 'Import a mock exam';
  if (error) return <p className="page error" role="alert">{error.message}</p>;
  if (!data) return <p className="page muted">Loading…</p>;
  if (noteId && (!noteSource || !data.note)) return <div className="page"><h1>This source note couldn’t be opened</h1><Link className="button" to="/notes">Go to Notes</Link></div>;
  const chosenDeck = mode === 'cards' && !noteId ? data.decks.find((entry) => entry.id === deck) : undefined;
  const suggestedCourse = params.get('course') ?? data.note?.courseId ?? '';
  const courseId = data.courses.some((entry) => entry.id === (course ?? suggestedCourse)) ? course ?? suggestedCourse : '';
  const title = name.trim() || data.note?.title.trim() || '';
  const fields = (
    <div className="inline-form">
      {mode === 'cards' && !noteId && <label>Save cards in<select aria-label="Save cards in" value={chosenDeck?.id ?? ''} onChange={(event) => setDeck(event.target.value)}>
        <option value="">New deck</option>
        {data.decks.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
      </select></label>}
      {!chosenDeck && <>
        <label>{mode === 'cards' ? 'Deck title' : mode === 'lesson' ? 'Lesson title' : 'Mock exam title'}
          <input value={name} placeholder={data.note?.title || undefined} maxLength={180} onChange={(event) => setName(event.target.value)} />
        </label>
        <label>File under<select aria-label="File under" value={courseId} onChange={(event) => setCourse(event.target.value)}>
          <option value="">No {words.course}</option>
          {data.courses.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select></label>
      </>}
      {mode === 'exam' && <label>Time limit<select value={minutes} onChange={(event) => setMinutes(event.target.value)}>
        <option value="">No time limit</option>
        {[15, 30, 45, 60, 90, 120].map((value) => <option key={value} value={value}>{value} minutes</option>)}
      </select></label>}
    </div>
  );
  return (
    <div className="page">
      <Link className="button quiet back-link" to={back}>{back.startsWith('/notes/') ? 'Back to your note' : back.startsWith('/cards/') ? 'Back to the deck' : back.startsWith('/cards') ? 'Back to Flashcards' : back.startsWith('/exams') ? 'Back to Exam Hall' : 'Back to Study'}</Link>
      <h1>{heading}</h1>
      {data.note && <p>Source: <Link to={noteSource}>{data.note.title || 'Untitled note'}</Link></p>}
      {mode === 'cards' && <BulkPaste
        noun="card" plural="cards" testId="outline-import" defaultOpen summary="Preview cards from your outline"
        controls={fields} initialText={data.note?.body ?? ''} savedSource={Boolean(noteId)}
        instructions="Use headings with bullet points, term–definition pairs, or mark each word to hide with double braces. Review the cards before saving."
        example={'## What does a cell membrane do?\n- It controls what enters and leaves the cell.\n\nPlants make food through {{photosynthesis}}.'}
        formatHint=" Try “Osmosis: water moving through a membrane” or “Water boils at {{100}} °C.”"
        parse={(text) => {
          const outline = parseOutlineCards(text);
          return noteId && !outline.items.length ? parseReadingCards(text.replace(/^#{1,6}\s.*$/gm, '')) : outline;
        }} describe={(card) => `${card.front} → ${card.back}`}
        blocked={!chosenDeck && !title} previewAll
        onAdd={async (entries) => navigate(`/cards/${await saveImportedCards(title, courseId || null, entries, chosenDeck?.id, noteId ? noteSource : undefined)}`, { state: { cardsSaved: entries.length } })}
      />}
      {mode === 'lesson' && <BulkPaste
        noun="checkpoint" plural="checkpoints" testId="lesson-import" defaultOpen summary="Preview the lesson"
        controls={fields} instructions="Start checkpoints with ## headings. Paste lesson text or choose a file. You can include examples, explanation checks, key points, and practice questions."
        example={'## Opportunity cost\nTeaching: Opportunity cost is the value of the next best choice given up.\nExample: Studying instead of working means giving up the wages from that shift.\nKey point: The next best alternative\nExplain: What did you give up?\nPractice:\n1. What does opportunity cost measure?\nAnswer: The next best alternative given up.'}
        formatHint=" Paste the lesson text, with one checkpoint per ## heading."
        parse={parseLesson}
        describe={(checkpoint) => `${checkpoint.title} · ${checkpoint.teaching || checkpoint.example || 'Teaching to add'} · ${checkpoint.questions.length} ${checkpoint.questions.length === 1 ? 'question' : 'questions'} · ${checkpoint.keyPoints.length} key ${checkpoint.keyPoints.length === 1 ? 'point' : 'points'}`}
        describeSkipped="Practice text to check"
        blocked={!title} previewAll buttonLabel="Save lesson"
        onAdd={async (entries) => navigate(`/study/lessons/${(await importLesson(title, courseId || null, entries)).id}`)}
      />}
      {mode === 'exam' && <BulkPaste
        noun="question" plural="questions" testId="exam-import" defaultOpen summary="Preview the practice test"
        controls={fields} instructions="Paste the practice test and its answers, or choose a file. Starting it saves a reusable practice set and hides the answers in Exam Hall."
        example={'1. What does GDP measure?\nA) Prices\nB) Total output\nC) Interest rates\nAnswer: B'}
        parse={parseQuestions} describe={(question) => `${question.prompt} · ${question.options.length ? question.options[question.correctOption ?? 0] : question.modelAnswer}`}
        blocked={!title} previewAll buttonLabel="Save and start exam"
        onAdd={async (entries) => {
          const startedAt = Date.now();
          const durationMinutes = Number(minutes) || null;
          await beginExam({
            id: crypto.randomUUID(), name: title, courseId: courseId || null, durationMinutes, startedAt,
            endsAt: durationMinutes ? startedAt + durationMinutes * 60_000 : null,
            questionIds: entries.map(() => crypto.randomUUID()), answers: {}, position: 0,
          }, entries);
          navigate('/exams/run');
        }}
      />}
    </div>
  );
}
