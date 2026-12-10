import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { readSyllabusText, TEXT_IMPORT_ACCEPT } from '../data/pasteFiles';
import { importSyllabusItems } from '../data/planner';
import { SyllabusGradingReview } from '../components/SyllabusGradingReview';
import { suggestSyllabusGradeWeights } from '../data/syllabusGrading';
import { SyllabusContactReview } from '../components/SyllabusContactReview';
import { suggestSyllabusContacts } from '../data/syllabusContacts';
import { useSchoolWords } from '../data/schoolLevel';
import { getCourse, hashFile, materialsForCourse, requestKeepFiles, storeMaterial } from '../data/store';
import { ClassMeetingLinks } from '../components/ClassMeetingLinks';
import { meetingLinksIn } from '../data/scheduleLinks';
import { parseSyllabus } from '../data/syllabusRules';
import type { Course, Material, PlannerItem } from '../data/types';

export function SyllabusImport({ courses, items, initialCourse, initiallyOpen = false }: {
  courses: Course[];
  items: PlannerItem[];
  initialCourse: string;
  initiallyOpen?: boolean;
}) {
  const words = useSchoolWords();
  const available = courses.filter((course) => course.status === 'active');
  const [destination, setDestination] = useState<string>();
  const [sourceLinks, setSourceLinks] = useState<string[]>([]);
  const [showMeetingLinks, setShowMeetingLinks] = useState(false);
  const [year, setYear] = useState('');
  const [text, setText] = useState('');
  const [contactReview, setContactReview] = useState<ReturnType<typeof suggestSyllabusContacts>>();
  const [gradingReview, setGradingReview] = useState<(ReturnType<typeof suggestSyllabusGradeWeights> & { draftId: string })>();
  const [review, setReview] = useState(false);
  const [saved, setSaved] = useState<Material>();
  const [busy, setBusy] = useState('');
  const [warning, setWarning] = useState('');
  const [failure, setFailure] = useState('');
  const [message, setMessage] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const inProgress = useRef(false);
  const course = available.find((entry) => entry.id === (destination ?? initialCourse));
  const courseId = course?.id;
  const meetingLinks = useMemo(() => [...new Set([...sourceLinks, ...meetingLinksIn(text)])], [sourceLinks, text]);
  const found = parseSyllabus(text, year, items.filter((item) => item.courseId === courseId));

  async function upload(file: File) {
    if (!courseId || inProgress.current) return;
    inProgress.current = true;
    // Lock the destination while saving. Reading dates is optional and never gates the original.
    setDestination(courseId);
    setBusy('Saving the syllabus…');
    setFailure('');
    setWarning('');
    setMessage('');
    setText('');
    setSaved(undefined);
    setContactReview(undefined);
    setGradingReview(undefined);
    setSourceLinks([]); setShowMeetingLinks(false);
    try {
      if ((await getCourse(courseId))?.status !== 'active') throw new Error(`Choose an active ${words.course} first.`);
      if (!file.size) throw new Error('This file is empty.');
      const signal = new AbortController().signal;
      const hash = await hashFile(file, signal, () => {});
      const existing = (await materialsForCourse(courseId)).find((item) => item.kind === 'upload' && item.courseId === courseId && item.topicId === null && item.hash === hash);
      const original = existing ?? await storeMaterial(file, hash, { courseId, topicId: null }, signal, () => {});
      setSaved(original);
      void requestKeepFiles().catch(() => {});
      setBusy('Reading the syllabus…');
      setReview(true);
      try {
        const { text: extracted, linkTargets } = await readSyllabusText(file);
        const links = meetingLinksIn([extracted, ...linkTargets].join('\n'));
        setSourceLinks(links);
        if (extracted.trim()) {
          setText(extracted);
          setContactReview(suggestSyllabusContacts(extracted));
          setGradingReview({ ...suggestSyllabusGradeWeights(extracted), draftId: crypto.randomUUID() });
        }
        else setWarning('No text could be read from this file. You can paste dates to review below.');
      } catch {
        setWarning('The file was saved, but its text couldn’t be read. You can paste dates to review below.');
      }
    } catch (error) {
      setFailure(`The syllabus wasn’t saved. ${(error as Error).message}`);
    } finally {
      setBusy('');
      inProgress.current = false;
    }
  }

  async function addDeadlines() {
    if (!courseId || !found.items.length || inProgress.current) return;
    inProgress.current = true;
    setBusy('Adding dates…');
    setFailure('');
    setMessage('');
    try {
      if ((await getCourse(courseId))?.status !== 'active') throw new Error(`Choose an active ${words.course} first.`);
      const count = found.items.length;
      await importSyllabusItems(courseId, found.items);
      setMessage(`Added ${count} ${count === 1 ? 'deadline' : 'deadlines'}.`);
      setText('');
    } catch (error) {
      setFailure(`The dates couldn’t be added. ${(error as Error).message}`);
    } finally {
      setBusy('');
      inProgress.current = false;
    }
  }

  return (
    <details className="bulk-paste" data-testid="syllabus-import" open={initiallyOpen || undefined}>
      <summary>Upload Syllabus</summary>
      <p className="muted small">StudyForge fills in the deadlines, instructor contacts, and grading weights it finds for you to review. The original goes in the {words.course}’s Files; the details aren’t added until you confirm.</p>
      <div className="inline-form">
        {available.length ? (
          <label>Save to {words.course}
            <select aria-label={`Save to ${words.course}`} value={courseId ?? ''} disabled={Boolean(busy)} onChange={(event) => {
              setDestination(event.target.value);
              setSaved(undefined);
              setContactReview(undefined);
              setGradingReview(undefined);
              setSourceLinks([]); setShowMeetingLinks(false);
              setText('');
              setWarning('');
              setFailure('');
              setMessage('');
            }}>
              <option value="">Choose a {words.course}</option>
              {available.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}{entry.code ? ` (${entry.code})` : ''}{entry.term ? ` · ${entry.term}` : ''}</option>)}
            </select>
          </label>
        ) : <p><Link to="/courses">Add a {words.course}</Link> before uploading a syllabus.</p>}
        <div className="session-actions">
          <button type="button" className="button primary" disabled={!courseId || Boolean(busy)} onClick={() => picker.current?.click()}>Choose syllabus file</button>
          <input ref={picker} hidden type="file" accept={TEXT_IMPORT_ACCEPT} aria-label="Syllabus file" disabled={!courseId || Boolean(busy)} onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void upload(file);
          }} />
        </div>
      </div>
      {saved && <p className="success-note" role="status"><Link to={`/files/${saved.id}`}>{saved.name}</Link> saved in <Link to={`/courses/${saved.courseId}`}>{course?.name} Files</Link>.</p>}
      {busy && <p role="status">{busy}</p>}
      {warning && <p className="muted" role="status">{warning}</p>}
      {failure && <p className="error" role="alert">{failure}</p>}
      {message && <p className="success-note" role="status">{message}</p>}
      {course && contactReview && (contactReview.contacts.length > 0 || contactReview.ambiguous) &&
        <SyllabusContactReview course={course} {...contactReview} busy={Boolean(busy)} />}
      {courseId && gradingReview && (gradingReview.rows.length > 0 || gradingReview.conflict) &&
        <SyllabusGradingReview key={gradingReview.draftId} courseId={courseId} rows={gradingReview.rows} conflict={gradingReview.conflict} busy={Boolean(busy)} />}
      {courseId && <details onToggle={event => setShowMeetingLinks(event.currentTarget.open)}>
        <summary>{meetingLinks.length ? 'Review online meeting links found in the syllabus' : 'Add an online meeting link'}</summary>
        {showMeetingLinks && <ClassMeetingLinks key={courseId} courseId={courseId} suggested={meetingLinks} />}
      </details>}
      {courseId && (
        <details open={review} onToggle={(event) => setReview(event.currentTarget.open)}>
          <summary>Review or paste dates <span className="muted small">(optional)</span></summary>
          <p className="muted small">Use one date per line, like “Midterm — March 15, 2027.” Nothing goes to Planner until you confirm.</p>
          <label>Year for dates without one
            <input inputMode="numeric" maxLength={4} placeholder="2027" value={year} disabled={Boolean(busy)} onChange={(event) => setYear(event.target.value.trim())} />
          </label>
          <label>Dates from the syllabus
            <textarea aria-label="List of deadlines to import" value={text} disabled={Boolean(busy)} rows={5} onChange={(event) => { setText(event.target.value); setMessage(''); }} />
          </label>
          {text.trim() && (
            <div className="bulk-preview" aria-live="polite">
              <p><strong>{found.items.length ? `Found ${found.items.length} ${found.items.length === 1 ? 'date' : 'dates'} to review.` : 'No new dates found yet.'}</strong></p>
              {found.items.length > 0 && <ol className="bulk-list">{found.items.map((item) => (
                <li key={`${item.title}-${item.dueDate}`}>{item.title} · {item.dueDate} · {item.type}{item.points === null ? '' : ` · ${item.points} points`}</li>
              ))}</ol>}
              {found.skipped.length > 0 && <details className="bulk-skipped">
                <summary>{found.skipped.length} {found.skipped.length === 1 ? 'line will' : 'lines will'} be left out</summary>
                <ul>{found.skipped.map((line, index) => <li key={index}>{line}</li>)}</ul>
              </details>}
            </div>
          )}
          <button className="button" type="button" disabled={Boolean(busy) || !found.items.length} onClick={() => void addDeadlines()}>
            {found.items.length === 1 ? 'Add this deadline' : 'Add deadlines'}
          </button>
        </details>
      )}
    </details>
  );
}
