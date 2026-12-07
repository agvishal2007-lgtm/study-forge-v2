import { useSchoolWords } from '../data/schoolLevel';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BulkPaste } from '../components/BulkPaste';
import { beginExam } from '../data/exams';
import { listDecks, saveImportedCards } from '../data/flashcards';
import { importLesson } from '../data/guided';
import { getNote } from '../data/notes';
import { parseQuestions } from '../data/pasteRules';
import { listAllCourses } from '../data/store';
import { parseLesson, parseOutlineCards } from '../data/studyImports';
import { useLive } from '../data/useLive';
import { parseReadingCards, safeReadingSource, READING_MAX } from '../data/readingCards';

type ImportMode = 'cards' | 'lesson' | 'exam';

export function StudyImportPage({ mode }: { mode: ImportMode }) {
  const words = useSchoolWords();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const noteId = params.get('note');
  const reading = mode === 'cards' && params.get('reading') === '1';
  const [source, setSource] = useState('');
  const [name, setName] = useState('');
  const [course, setCourse] = useState<string>();
  const [deck, setDeck] = useState(params.get('deck') ?? '');
  const [minutes, setMinutes] = useState('30');
  const { data, error } = useLive(async () => {
    const [courses, decks, note] = await Promise.all([listAllCourses(), listDecks(), noteId ? getNote(noteId) : Promise.resolve(undefined)]);
    return { courses, decks, note };
  }, [noteId]);
  const back = mode === 'cards' ? (noteId && !reading ? `/notes/${noteId}` : '/cards') : mode === 'lesson' ? '/study' : '/exams';
  const heading = mode === 'cards' ? (reading ? 'Make flashcards from a reading' : 'Make flashcards from notes') : mode === 'lesson' ? 'Import a lesson' : 'Import a mock exam';
  if (error) return <p className="page error" role="alert">{error.message}</p>;
  if (!data) return <p className="page muted">Loading…</p>;
  const chosenDeck = mode === 'cards' && !reading ? data.decks.find((entry) => entry.id === deck) : undefined;
  const suggestedCourse = params.get('course') ?? data.note?.courseId ?? '';
  const courseId = data.courses.some((entry) => entry.id === (course ?? suggestedCourse)) ? course ?? suggestedCourse : '';
  const title = name.trim() || data.note?.title.trim() || '';
  const fields = (
    <div className="inline-form">
      {mode === 'cards' && !reading && <label>Save cards in<select aria-label="Save cards in" value={chosenDeck?.id ?? ''} onChange={(event) => setDeck(event.target.value)}>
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
      <Link to={back}>Back</Link>
      <h1>{heading}</h1>
      {reading && <label>Reading source (HTTPS link)
        <input type="url" value={source} maxLength={2048} onChange={(event) => setSource(event.target.value)} />
        <small>Paste a link and the passage you want to study. The site is never opened by the importer. The saved link keeps its page address, without query parameters or fragments.</small>
      </label>}
      {mode === 'cards' && <BulkPaste
        noun="card" plural="cards" testId="outline-import" summary={reading ? 'Preview cards from this reading' : 'Preview cards from your outline'}
        controls={fields} initialText={data.note?.body ?? ''}
        instructions={reading ? `Copy the passage or choose a file. Study Forge makes fill-in-the-blank cards with answers copied from your reading. It uses at most ${READING_MAX.toLocaleString()} characters. Check each card before saving.` : "Use headings with bullet points, term–definition pairs, or mark each word to hide with double braces. Review the cards before saving."}
        example={'## What is an asset?\n- A resource controlled by the business.\n\nA business records the purchase in its {{journal}}.'}
        formatHint={reading ? " Try a complete sentence or mark the word you want to hide with double braces, like {{resources}}." : " Try “Assets — resources the business controls” or “Assets = {{Liabilities}} + Equity.”"}
        parse={reading ? parseReadingCards : parseOutlineCards} describe={(card) => `${card.front} → ${card.back}`}
        blocked={(!chosenDeck && !title) || (reading && !safeReadingSource(source))} previewAll
        onAdd={async (entries) => navigate(`/cards/${await saveImportedCards(title, courseId || null, entries, chosenDeck?.id, reading ? safeReadingSource(source) : undefined)}`)}
      />}
      {mode === 'lesson' && <BulkPaste
        noun="checkpoint" plural="checkpoints" testId="lesson-import" summary="Preview the lesson"
        controls={fields} instructions="Start checkpoints with ## headings. Paste lesson text or choose a file. You can include examples, explanation checks, key points, and practice questions."
        example={'## Opportunity cost\nTeaching: Opportunity cost is the value of the next best choice given up.\nExample: Studying instead of working means giving up the wages from that shift.\nKey point: The next best alternative\nExplain: What did you give up?\nPractice:\n1. What does opportunity cost measure?\nAnswer: The next best alternative given up.'}
        formatHint=" Paste the lesson text, with one checkpoint per ## heading."
        parse={parseLesson}
        describe={(checkpoint) => `${checkpoint.title} · ${checkpoint.teaching || checkpoint.example || 'Teaching to add'} · ${checkpoint.questions.length} questions · ${checkpoint.keyPoints.length} key points`}
        describeSkipped="Practice text to check"
        blocked={!title} previewAll buttonLabel="Save lesson"
        onAdd={async (entries) => navigate(`/study/lessons/${(await importLesson(title, courseId || null, entries)).id}`)}
      />}
      {mode === 'exam' && <BulkPaste
        noun="question" plural="questions" testId="exam-import" summary="Preview the practice test"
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
