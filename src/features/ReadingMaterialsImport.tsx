import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BulkPaste } from '../components/BulkPaste';
import { beginExam } from '../data/exams';
import { videoStudyText } from '../data/videoNotes';
import { getMaterialStudySource } from '../data/materialStudySource';
import type { Note } from '../data/types';
import { saveImportedCards } from '../data/flashcards';
import { getNote, listNotes, saveNote } from '../data/notes';
import { formatStamp, isMomentNote } from '../data/momentRules';
import { plainNote } from '../data/noteFormat';
import { saveReadingQuiz } from '../data/practice';
import { parseReadingCards, READING_MAX, safeReadingSource, savedFileSource, savedNoteSource } from '../data/readingCards';
import { DETAILED_NOTE_MAX, draftReadingQuiz, draftStudyNote, readingReference, STUDY_NOTE_MAX_CHARS, writeStudyNote, type StudyLine } from '../data/readingMaterials';
import { useSchoolWords } from '../data/schoolLevel';
import { listAllCourses } from '../data/store';
import { useLive } from '../data/useLive';
import './ReadingActions.css';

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

interface Props { initial: string | null; suggestedCourse: string; noteId: string | null; materialId: string | null; useTranscript: boolean; sectionId?: string | null }
type ManualInput = Pick<Note, 'id' | 'body' | 'updatedAt'> & { label: string; linked: boolean };
type SavedSource = Pick<Note, 'id' | 'title' | 'body' | 'courseId' | 'topicId' | 'materialId' | 'updatedAt'> & {
  manualInputs?: ManualInput[];
  studySourceKind?: 'transcript' | 'lecture section' | 'slides' | 'file'; notice?: string; sourcePath?: string;
};
export function ReadingMaterialsImport({ initial, suggestedCourse, noteId, materialId, useTranscript, sectionId }: Props) {
  const notePath = savedNoteSource(`/notes/${noteId ?? ''}`);
  const filePath = savedFileSource(`/files/${materialId ?? ''}`);
  const sourcePath = noteId ? notePath : filePath;
  const { data: result, error } = useLive(async () => {
    let saved: SavedSource | undefined;
    if (noteId && notePath) {
      const note = await getNote(notePath.slice('/notes/'.length));
      if (note) saved = { ...note, body: videoStudyText(note.body) };
    }
    if (!noteId && filePath) {
      saved = await getMaterialStudySource(filePath.slice('/files/'.length), useTranscript, sectionId);
      if (saved.studySourceKind === 'transcript' && initial === 'notes') {
        const source = saved;
        saved.manualInputs = (await listNotes()).filter(note => note.lectureMark !== 'heading' && !note.lectureSlide &&
          !/^Reading source: [^\n]+\n## Study excerpts(?:\n|$)/.test(note.body) && plainNote(note.body).trim() &&
          (note.materialId === source.materialId || Boolean(source.courseId && note.courseId === source.courseId && !isMomentNote(note))))
          .map(note => ({
            id: note.id, body: note.body, updatedAt: note.updatedAt,
            label: note.title.trim().slice(0, 120) || (isMomentNote(note) ? `Note at ${formatStamp(note.atMs)}` : 'Untitled note'),
            linked: note.materialId === source.materialId,
          }));
      }
    }
    return { saved };
  }, [noteId, notePath, filePath, useTranscript, sectionId, initial]);
  if (!noteId && !materialId) return <ImportDraft initial={initial} suggestedCourse={suggestedCourse} />;
  if (error) return <div className="page"><h1>This source couldn’t be read</h1><p className="error" role="alert">{error.message}</p><Link className="button quiet back-link" to={sourcePath || (noteId ? '/notes' : '/library')}>Back to source</Link></div>;
  if (!result) return <p className="page muted" role="status">Reading the saved source…</p>;
  if (!result.saved) return <div className="page"><h1>This source couldn’t be opened</h1><Link className="button quiet back-link" to={noteId ? '/notes' : '/library'}>Go back</Link></div>;
  const openedSource = result.saved.sourcePath ?? sourcePath;
  return <ImportDraft key={`${openedSource}:${result.saved.updatedAt}:${initial ?? ''}`} initial={initial} suggestedCourse={result.saved.courseId ?? ''} saved={result.saved} sourcePath={openedSource} />;
}

function ImportDraft({ initial, suggestedCourse, saved, sourcePath = '' }: Pick<Props, 'initial' | 'suggestedCourse'> & { saved?: SavedSource; sourcePath?: string }) {
  const words = useSchoolWords();
  const navigate = useNavigate();
  const [output, setOutput] = useState<Output>(initial === 'notes' || initial === 'quiz' || (saved && initial === 'exam') ? initial : 'cards');
  const lectureSource = saved?.studySourceKind === 'transcript' || saved?.studySourceKind === 'lecture section';
  const transcriptNotes = initial === 'notes' && saved?.studySourceKind === 'transcript';
  const [lectureMode, setLectureMode] = useState<'full' | 'gaps'>('full');
  const [manualIds, setManualIds] = useState(() => new Set(saved?.manualInputs?.filter(note => note.linked).map(note => note.id)));
  const [noteDepth, setNoteDepth] = useState<'compact' | 'detailed'>(lectureSource || initial === 'notes' ? 'detailed' : 'compact');
  const [noteFocus, setNoteFocus] = useState('');
  const [name, setName] = useState('');
  const [minutes, setMinutes] = useState('30');
  const [course, setCourse] = useState(suggestedCourse);
  const [link, setLink] = useState('');
  const [sourceName, setSourceName] = useState('');
  const { data: courses, error } = useLive(listAllCourses);
  const config = SETTINGS[output];
  if (error) return <p className="page error" role="alert">{error.message}</p>;
  if (!courses) return <p className="page muted">Loading…</p>;
  const keepRecordingCourse = transcriptNotes && output === 'notes';
  const fillGaps = keepRecordingCourse && lectureMode === 'gaps';
  const manualInputs = fillGaps ? saved?.manualInputs?.filter(note => manualIds.has(note.id)) ?? [] : [];
  const existingNotes = manualInputs.map(note => plainNote(note.body)).join('\n\n');
  const extendedNotes = output === 'notes' && (noteDepth === 'detailed' || Boolean(noteFocus.trim()) || fillGaps);
  const matchedCourse = courses.find((entry) => entry.id === (keepRecordingCourse ? saved?.courseId : course));
  const courseId = keepRecordingCourse ? saved?.courseId ?? null : matchedCourse?.id ?? null;
  const source = sourcePath || (output === 'cards' ? safeReadingSource(link) : readingReference(link, sourceName));
  const sourceTitle = saved?.title.trim() || 'Untitled source';
  const title = name.trim() || (saved ? `${sourceTitle} · ${{ cards: 'Flashcards', notes: (fillGaps ? 'Lecture notes addendum' : keepRecordingCourse ? 'Lecture notes' : 'Study guide'), quiz: 'Practice quiz', exam: 'Practice test' }[output]}` : '');
  const topicId = courseId === saved?.courseId ? saved?.topicId ?? null : null;
  const materialId = courseId === saved?.courseId ? saved?.materialId ?? null : null;
  const sourceKind = saved?.studySourceKind === 'lecture section' ? 'this lecture section' : saved?.studySourceKind === 'transcript' ? 'this transcript'
    : saved?.studySourceKind === 'slides' ? 'this slideshow' : sourcePath.startsWith('/files/') ? 'this file' : 'this note';
  const mixUrl = '/study/create?' + new URLSearchParams({
    ...(saved ? sourcePath.startsWith('/notes/') ? { note: saved.id } : { material: saved.id } : {}),
    ...(courseId ? { course: courseId } : {}),
    output,
  }).toString();
  const heading = keepRecordingCourse ? 'Draft lecture notes from transcript' : saved ? config.title.replace(/a reading|this note/, sourceKind) : config.title;
  const summary = saved ? config.summary.replace('this reading', sourceKind) : config.summary;
  const parse = (text: string): { items: ImportEntry[]; skipped: string[] } => {
    if (output === 'cards') {
      const outline = parseReadingCards(text);
      const found = saved && !outline.items.length ? parseReadingCards(text.replace(/^#{1,6}\s.*$/gm, '')) : outline;
      return { ...found, items: found.items.map((row) => ({ output: 'cards', row })) };
    }
    if (output === 'notes') {
      if (fillGaps && !manualInputs.length) return { items: [], skipped: [] };
      const found = draftStudyNote(text, { depth: noteDepth, focus: noteFocus, existingNotes: fillGaps ? existingNotes : undefined });
      return { ...found, items: found.items.map((row) => ({ output: 'notes', row })) };
    }
    const outline = draftReadingQuiz(text);
    const found = saved && !outline.items.length ? draftReadingQuiz(text.replace(/^#{1,6}\s.*$/gm, '')) : outline;
    return { ...found, items: found.items.map((row) => ({ output, row })) };
  };
  return (
    <div className="page reading-import">
      <header className="reading-import-head">
        <Link className="button quiet reading-import-back" to={sourcePath || config.back}>Back</Link>
        <h1>{heading}</h1>
      </header>
      {sourcePath && <p>Source: <Link to={sourcePath}>{sourceTitle}</Link>. The original stays unchanged.</p>}
      {saved?.notice && <p className="notice">{saved.notice}</p>}
      <p><Link className="button" to={mixUrl}>{saved ? 'Combine with other sources' : 'Choose saved study sources'}</Link></p>
      {keepRecordingCourse && <p className="muted small">The draft uses the saved transcript and won’t run transcription again. Choose Full lecture notes if you didn’t take any notes. Nothing is saved until you choose to save the draft.</p>}
      <label>What do you want to make?
        <select value={output} onChange={(event) => setOutput(event.target.value as Output)}>
          <option value="cards">Flashcards</option>
          <option value="notes">Study notes</option>
          <option value="quiz">Practice quiz</option>
          {saved && <option value="exam">Timed practice test</option>}
        </select>
      </label>
      {keepRecordingCourse && <label>Lecture notes mode
        <select value={lectureMode} onChange={(event) => setLectureMode(event.target.value === 'gaps' ? 'gaps' : 'full')}>
          <option value="full">Full lecture notes</option>
          <option value="gaps">Build on my notes</option>
        </select>
      </label>}
      {fillGaps && <section aria-label="Existing notes to compare">
        <p className="muted small">Compare the transcript to selected saved notes. The draft removes clear overlaps and suggests transcript excerpts that might fill gaps. It saves as a separate addendum and never overwrites your notes.</p>
        {existingNotes.length > STUDY_NOTE_MAX_CHARS && <p className="notice">Only the first {STUDY_NOTE_MAX_CHARS.toLocaleString()} characters of the selected notes are compared. Choose fewer notes to compare them in full.</p>}
        {!saved?.manualInputs?.length ? <p className="notice">No written notes are available for this recording or its course. Choose Full lecture notes instead.</p> :
          <fieldset>
            <legend>Choose the notes to compare</legend>
            {saved.manualInputs.map(note => <label key={note.id}>
              <input type="checkbox" checked={manualIds.has(note.id)} onChange={event => {
                const checked = event.target.checked;
                setManualIds(current => {
                  const next = new Set(current);
                  if (checked) next.add(note.id);
                  else next.delete(note.id);
                  return next;
                });
              }} /> {note.label} ({note.linked ? 'this recording' : 'same course'})
            </label>)}
          </fieldset>}
      </section>}
      {!saved && <label>Reading source (HTTPS link)
        <input type="url" value={link} maxLength={2048} onChange={(event) => setLink(event.target.value)} />
        <small>The importer never opens the site. A saved link keeps the page address without query parameters or fragments.</small>
      </label>}
      {!saved && output !== 'cards' && <label>Source name if there’s no link
        <input value={sourceName} maxLength={180} onChange={(event) => setSourceName(event.target.value)} placeholder="Book, chapter, or file name" />
      </label>}
      <BulkPaste<ImportEntry>
        noun={config.noun} plural={config.plural} testId="outline-import" summary={summary} defaultOpen={transcriptNotes} savedSource={Boolean(saved)} initialText={saved?.body ?? ''}
        controls={<div className="inline-form">
          <label>{config.label}<input value={name} maxLength={180} placeholder={saved ? title : undefined} onChange={(event) => setName(event.target.value)} /></label>
          {keepRecordingCourse ? <p>Saved with the recording’s {words.course}: <strong>{matchedCourse?.name ?? (courseId ? 'Original course' : 'No ' + words.course)}</strong></p> :
            <label>File under<select aria-label="File under" value={courseId ?? ''} onChange={(event) => setCourse(event.target.value)}>
              <option value="">No {words.course}</option>
              {courses.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
            </select></label>}
          {output === 'notes' && <>
            <label>Note detail<select value={noteDepth} onChange={(event) => setNoteDepth(event.target.value === 'detailed' ? 'detailed' : 'compact')}>
              <option value="compact">Quick outline</option>
              <option value="detailed">Detailed notes</option>
            </select></label>
            <label>Focus (optional)<input value={noteFocus} maxLength={180} onChange={(event) => setNoteFocus(event.target.value)} placeholder="Words or topics from the source" /><small>Matching words are prioritized in the draft.</small></label>
          </>}
          {output === 'exam' && <label>Time limit<select value={minutes} onChange={(event) => setMinutes(event.target.value)}>
            <option value="">No time limit</option>
            {[15, 30, 45, 60, 90, 120].map((value) => <option key={value} value={value}>{value} minutes</option>)}
          </select></label>}
        </div>}
        instructions={`${saved ? 'Review what was drafted from your saved source below.' : 'Copy the passage or choose a file.'} ${output === 'notes' ? 'Notes use up to ' + (noteDepth === 'detailed' ? DETAILED_NOTE_MAX : 24) + ' excerpts and keep source headings where available. They don’t invent explanations or details that aren’t in the source.' : output === 'quiz' || output === 'exam' ? 'Make up to 24 typed-answer questions. Review the answers before saving.' : 'Study Forge makes fill-in-the-blank cards with answers copied from the source.'} The importer uses at most ${(extendedNotes ? STUDY_NOTE_MAX_CHARS : READING_MAX).toLocaleString()} characters.`}
        example={'## How irrigation helped\nEarly farmers used irrigation to carry water to their communities.'}
        formatHint={fillGaps ? (manualInputs.length ? ' No additional excerpts found. Open the transcript to check coverage.' : ' Select at least one written note to compare.') : ' Try a complete sentence or a shorter passage.'}
        parse={parse}
        describe={(entry) => {
          if (entry.output === 'notes') return entry.row.heading ? `${entry.row.heading} — ${entry.row.text}` : entry.row.text;
          if (entry.output === 'quiz' || entry.output === 'exam') return `${entry.row.prompt} — Answer: ${entry.row.modelAnswer}`;
          if (entry.output !== 'cards') return '';
          return `${entry.row.front} → ${entry.row.back}`;
        }}
        previewAll blocked={!title || !source}
        buttonLabel={output === 'exam' ? 'Save and start exam' : output === 'notes' ? (fillGaps ? 'Save lecture notes addendum' : 'Save study note') : output === 'quiz' ? 'Save practice quiz' : undefined}
        onAdd={async (entries) => {
          if (output === 'notes') {
            if (keepRecordingCourse && saved) {
              const current = await getMaterialStudySource(saved.id, true);
              if (current.body !== saved.body || current.courseId !== courseId || current.topicId !== topicId || current.title !== saved.title || current.updatedAt !== saved.updatedAt) {
                throw new Error('The source changed. Return to the recording and open a fresh draft.');
              }
            }
            if (fillGaps) {
              const latestNotes = await Promise.all(manualInputs.map(note => getNote(note.id)));
              if (latestNotes.some((note, i) => !note || note.body !== manualInputs[i].body || note.updatedAt !== manualInputs[i].updatedAt)) {
                throw new Error('The notes you selected changed. Reopen the draft to preview the latest text.');
              }
            }
            const id = crypto.randomUUID();
            const excerptBody = writeStudyNote(entries.flatMap((entry) => entry.output === 'notes' ? [entry.row] : []), source);
            const body = fillGaps ? [excerptBody, '', '## Existing notes consulted', ...manualInputs.map(note => '- ' + note.label.replace(/\s+/g, ' '))].join('\n') : excerptBody;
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
            navigate(`/cards/${id}`, { state: { cardsSaved: entries.filter((entry) => entry.output === 'cards').length } });
          }
        }}
      />
    </div>
  );
}
