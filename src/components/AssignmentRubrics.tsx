import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { storeAssignmentRubricPdf, verifiedRubricPdf, type RubricPdfSave } from '../data/assignmentRubricFile';
import { getDb, notifyChanged } from '../data/db';
import { readPlainText } from '../data/pasteFiles';
import { getPlannerItem } from '../data/planner';
import { getMaterial, requestKeepFiles } from '../data/store';
import { cleanPlannerRubrics, plannerRubricProblem, PLANNER_RUBRIC_LIMITS, type PlannerItem, type PlannerRubric } from '../data/types';
import { useLive } from '../data/useLive';

const supported = /\.(?:pdf|docx|xlsx|txt|csv|tsv)$/iu;
const empty = { title: '', text: '' };

function checkRubricDestination(current: PlannerItem | undefined, title: string, before: PlannerRubric | null, courseId: string | null) {
  if (!current || current.type !== 'Assignment') throw new Error('The assignment no longer exists or is not an assignment.');
  if (current.courseId !== courseId) throw new Error('The assignment’s folder changed. Review its current course before saving the rubric.');
  const all = cleanPlannerRubrics(current.rubrics);
  const previous = before ? all.find(entry => entry.id === before.id) : null;
  if (before && (!previous || previous.updatedAt !== before.updatedAt)) {
    throw new Error('This rubric changed since you opened it. Reopen its saved copy before editing again.');
  }
  if (!previous && all.length >= PLANNER_RUBRIC_LIMITS.count) {
    throw new Error('This assignment already has four rubrics. Edit an existing rubric instead.');
  }
  if (all.some(entry => entry.id !== previous?.id && entry.title.toLowerCase() === title.trim().toLowerCase())) {
    throw new Error('A rubric with that name is already saved to this assignment.');
  }
  return { current, all, previous };
}

async function saveRubric(itemId: string, title: string, text: string, before: PlannerRubric | null, courseId: string | null, pdf: File | null) {
  const problem = plannerRubricProblem(title, text);
  if (problem) throw new Error(problem);

  const db = await getDb();
  let original: RubricPdfSave | undefined;
  if (pdf) {
    // Validate first, before writing any original. File storage is outside the Planner transaction.
    const lookup = db.transaction(['plannerItems', 'courses'], 'readonly');
    const [item, course] = await Promise.all([
      lookup.objectStore('plannerItems').get(itemId),
      courseId ? lookup.objectStore('courses').get(courseId) : Promise.resolve(null),
    ]);
    await lookup.done;
    checkRubricDestination(item, title, before, courseId);
    if (courseId && (!course || course.status === 'trashed')) throw new Error('The assignment’s course folder is unavailable.');
    original = await storeAssignmentRubricPdf(pdf, courseId);
    void requestKeepFiles().catch(() => {});
  }

  try {
    const tx = db.transaction(['plannerItems', 'courses', 'materials'], 'readwrite');
    const items = tx.objectStore('plannerItems');
    const [item, course, stored] = await Promise.all([
      items.get(itemId),
      original && courseId ? tx.objectStore('courses').get(courseId) : Promise.resolve(null),
      original ? tx.objectStore('materials').get(original.material.id) : Promise.resolve(null),
    ]);
    const { current, all, previous } = checkRubricDestination(item, title, before, courseId);
    if (original && (courseId && (!course || course.status === 'trashed')
      || !stored || stored.status === 'trashed' || stored.hash !== original.material.hash
      || stored.courseId !== courseId || stored.topicId !== null)) {
      throw new Error('The original PDF or course folder changed before it could be linked.');
    }
    const updatedAt = Math.max(Date.now(), current.updatedAt + 1, (previous?.updatedAt ?? 0) + 1);
    const sourceMaterialId = stored?.id ?? previous?.sourceMaterialId;
    const rubric: PlannerRubric = { id: previous?.id ?? crypto.randomUUID(), title: title.trim(), text, updatedAt,
      ...(sourceMaterialId ? { sourceMaterialId } : {}) };
    const rubrics = previous ? all.map(entry => entry.id === previous.id ? rubric : entry) : [...all, rubric];
    await items.put({ ...current, rubrics, updatedAt,
      ...(stored ? { materialIds: [...new Set([...(current.materialIds ?? []), stored.id])] } : {}) });
    await tx.done;
    notifyChanged();
  } catch (problem) {
    if (!original?.created) throw problem;
    throw new Error('The original PDF was saved in Files but the rubric was not linked. ' +
      (problem instanceof Error ? problem.message : 'Review the assignment and try again.'));
  }
}

function RubricOriginal({ materialId }: { materialId: string }) {
  const { data: material, loading } = useLive(() => getMaterial(materialId), [materialId]);
  if (loading) return null;
  return material && material.status !== 'trashed'
    ? <Link to={`/files/${encodeURIComponent(material.id)}`}>Open original PDF</Link>
    : <p>Original PDF not available. The saved rubric text is still here.</p>;
}

export function AssignmentRubrics({ itemId }: { itemId: string }) {
  const { data: item, error: loadError } = useLive(() => getPlannerItem(itemId), [itemId]);
  const [draft, setDraft] = useState(empty);
  const [editing, setEditing] = useState<PlannerRubric | null>(null);
  const [fileDraft, setFileDraft] = useState<{ title: string; text: string; pdf: File | null } | null>(null);
  const [sourcePdf, setSourcePdf] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const action = useRef(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  if (!loadError && (!item || item.type !== 'Assignment')) return null;
  const rubrics = cleanPlannerRubrics(item?.rubrics);
  const full = rubrics.length >= PLANNER_RUBRIC_LIMITS.count;
  const formAvailable = !loadError && (!full || editing !== null);
  const overLimit = draft.text.length > PLANNER_RUBRIC_LIMITS.text
    || draft.text.split(/\r\n?|\n/u).filter(line => line.trim()).length > PLANNER_RUBRIC_LIMITS.lines;
  const change = (value: typeof empty) => {
    setDraft(value);
    setMessage('');
    setError('');
  };
  const readFile = async (file: File) => {
    if (action.current) return;
    setFileDraft(null);
    setError('');
    setMessage('');
    if (!supported.test(file.name)) {
      setError('Choose a PDF, Word (.docx), Excel (.xlsx), CSV, TSV, or text file.');
      return;
    }
    setBusy(true);
    action.current = true;
    try {
      const pdf = /\.pdf$/iu.test(file.name) ? await verifiedRubricPdf(file) : null;
      const text = await readPlainText(pdf ?? file);
      if (!text.trim()) {
        setError('No readable text was found. If this is a scan, use your device to recognize and copy the text, then paste it below.');
        // A scanned PDF can be retained as the original, but only once the student supplies the text and saves.
        if (pdf) {
          setSourcePdf(pdf);
          setDraft(previous => ({ ...previous, title: previous.title || file.name.replace(supported, '').trim().slice(0, PLANNER_RUBRIC_LIMITS.title) }));
        }
        return;
      }
      setFileDraft({ title: file.name.replace(supported, '').trim().slice(0, PLANNER_RUBRIC_LIMITS.title), text, pdf });
      setMessage('Text extracted. Compare the headings, table columns, and points to the original file before saving.');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Couldn’t read this rubric file. Paste its text instead.');
    } finally {
      action.current = false;
      setBusy(false);
    }
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (action.current) return;
    setMessage('');
    setError('');
    setBusy(true);
    action.current = true;
    try {
      await saveRubric(itemId, draft.title, draft.text, editing, item?.courseId ?? null, sourcePdf);
      setDraft(empty);
      setEditing(null);
      setFileDraft(null);
      setSourcePdf(null);
      setMessage(sourcePdf ? 'Rubric saved to this assignment. The original PDF is in Files.' : 'Rubric saved to this assignment.');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The rubric could not be saved.');
    } finally {
      action.current = false;
      setBusy(false);
    }
  };

  return (
    <section className="planner-group" aria-labelledby="assignment-rubrics-heading" data-testid="assignment-rubrics">
      <h2 id="assignment-rubrics-heading">Rubrics</h2>
      <p>Save the instructor’s rubric with this assignment. Draft checks are temporary and do not change the saved rubric.</p>
      {loadError && <p role="alert">Couldn’t load saved rubrics. Reopen the assignment to try again.</p>}
      {rubrics.length > 0 && <ul className="plain-list">
        {rubrics.map(rubric => <li key={rubric.id}>
          <details style={{ width: '100%', minWidth: 0 }}>
            <summary style={{ overflowWrap: 'anywhere' }}>{rubric.title}</summary>
            {rubric.sourceMaterialId && <RubricOriginal materialId={rubric.sourceMaterialId} />}
            <p style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{rubric.text}</p>
            <Link className="button" to={'/planner/rubric-review?' + new URLSearchParams({ assignment: itemId, rubric: rubric.id })}>Check my writing</Link>
          </details>
          <button type="button" className="text-button" disabled={busy || editing !== null || !!fileDraft || !!sourcePdf || !!draft.title || !!draft.text}
            onClick={() => { setEditing(rubric); setSourcePdf(null); change(rubric); }}>
            Edit {rubric.title}
          </button>
        </li>)}
      </ul>}
      {full && !editing && <p>Four rubrics are saved. Edit an existing one to update it.</p>}
      {formAvailable && <form onSubmit={(event) => void submit(event)}>
        <fieldset className="planner-group" disabled={busy}>
          <legend>{editing ? 'Edit saved rubric' : 'Add a rubric'}</legend>
          <label>Choose a rubric file
            <input type="file" accept=".pdf,.docx,.xlsx,.txt,.csv,.tsv" onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void readFile(file);
            }} />
          </label>
          <p>Choose a file or paste the rubric text below. When you save, the original PDF goes into {item?.courseId ? 'this assignment’s course Files' : 'your unfiled Library because this assignment has no course'}. Other file types provide text only.</p>
          {fileDraft && <div className="session-actions">
            <button type="button" className="button" onClick={() => {
              setDraft({ title: draft.title || fileDraft.title, text: fileDraft.text });
              setSourcePdf(fileDraft.pdf);
              setFileDraft(null);
            }}>{draft.text.trim() ? 'Replace rubric text with file text' : 'Use extracted rubric text'}</button>
            <button type="button" className="button quiet" onClick={() => { setFileDraft(null); setMessage(''); }}>Discard extracted text</button>
          </div>}
          {sourcePdf && <p style={{ overflowWrap: 'anywhere' }}>PDF to save: {sourcePdf.name}{' '}
            <button type="button" className="text-button" onClick={() => setSourcePdf(null)}>Don’t attach this PDF</button>
          </p>}
          <label>Rubric name<input maxLength={PLANNER_RUBRIC_LIMITS.title} value={draft.title} onChange={event => change({ ...draft, title: event.target.value })} /></label>
          <label>Rubric text<textarea rows={6} value={draft.text} onChange={event => change({ ...draft, text: event.target.value })} /></label>
          {overLimit && <p role="alert">This rubric exceeds 40,000 characters or 1,000 nonblank lines. Save it in smaller sections; no text was cut.</p>}
          <div className="session-actions">
            <button type="submit" className="button" disabled={!draft.title.trim() || !draft.text.trim() || !!fileDraft || overLimit}>Save rubric</button>
            {(editing || draft.title || draft.text || fileDraft || sourcePdf) && <button type="button" className="button quiet" onClick={() => {
              setEditing(null);
              change(empty);
              setFileDraft(null);
              setSourcePdf(null);
            }}>Cancel rubric edit</button>}
          </div>
        </fieldset>
      </form>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
