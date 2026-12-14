import { LiveNoteLayer } from '../components/LiveNoteLayer';
import { courseMeetingNow } from '../data/classNow';
import { schoolWords } from '../data/schoolLevel';
import { savedStudySource, savedStudySourceLabel, safeReadingSource } from '../data/readingCards';
import { ReadAloud } from '../components/ReadAloud';
import { VideoLectureTimeline } from '../components/VideoLectureNotes';
import { videoStudyText } from '../data/videoNotes';
import { CitedSourcePassage } from '../components/CitedSourcePassage';
import { PassageReader } from '../components/PassageReader';
import { StudyRecap } from '../components/StudyRecap';
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { getDisplayPrefs } from '../data/displayPrefs';
import { opensWriting } from '../data/studyToolRules';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { applyFormat, applyToBox, NoteToolbar } from '../components/NoteToolbar';
import { continueList, indentList, plainNote } from '../data/noteFormat';
import { equationInsertPoint } from '../data/equationTemplates';
import { useCalculator } from '../components/calculator/CalculatorWindow';

import { NoteView } from '../components/NoteView';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useStillHere } from '../components/useStillHere';
import { deleteNote, getNote, listNotes, NoteConflict, registerNoteEditor, saveNote } from '../data/notes';
import { findNoteTemplate, noteTemplateBody, type NoteTemplate } from '../data/noteTemplates';
import { authoredNoteTitle, classNoteTitle, linkedLectureTitle, numberedLectureTitle } from '../data/noteTitleSuggestions';
import './NoteTitleSuggestion.css';
import { getMaterial, listCourses, listTopics } from '../data/store';
import type { Note } from '../data/types';
import { useLive } from '../data/useLive';

type Status = 'loading' | 'missing' | 'blank' | 'unsaved' | 'saving' | 'saved' | 'failed' | 'conflict';
const SAVE_DELAY_MS = 600;

const STATUS_TEXT: Partial<Record<Status, string>> = {
  blank: 'Saves as you type',
  unsaved: 'Saving soon…',
  saving: 'Saving…',
  saved: 'Saved',
};

interface Draft {
  title: string;
  body: string;
  courseId: string | null;
  topicId: string | null;
  materialId: string | null;
  /** The page of the file this note is about, shown but not edited here. */
  page?: number | null;
}

/** Where a brand-new note is filed. An existing note keeps wherever it already is. */
export interface NoteStart {
  courseId: string | null;
  topicId: string | null;
  materialId: string | null;
}

/**
 * The note editor, on its own page or in a panel beside a file. Both use this one component, so
 * saving as you type, the other-tab conflict check and the save on leaving behave identically.
 */
export function NoteEditor({ id, start, panel = false, onDeleted, onClose, citation, template, recordingName, allowNew = panel, onFirstSave }: {
  id: string;
  start: NoteStart;
  /** Beside a file: no page padding, and no line pointing back at the file already on screen. */
  panel?: boolean;
  citation?: string;
  template?: NoteTemplate;
  allowNew?: boolean;
  onFirstSave?: () => void;
  /** Title of the actual running recording, if this panel belongs to one. */
  recordingName?: string;
  onDeleted: (where: { courseId: string | null }) => void;
  /** Leaves the note: Cancel when nothing was typed (nothing is saved), Done otherwise (saved first). */
  onClose?: () => void;
}) {
  const [previewing, setPreviewing] = useState(false);
  /*
   * Which view a note opens in is the student's choice, but a note with nothing in it always opens
   * ready to write: a preview of an empty note would be absurd. So this waits until the note has
   * loaded and only then switches, once, if there is something to preview.
   */
  const settled = useRef(false);
  const calculator = useCalculator();
  const { setInsertTarget } = calculator;
  const changeRef = useRef<(patch: { body: string }) => void>(() => undefined);
  // While this note is open, the calculator's Put in note adds answers here, after any equation the cursor is in.
  useEffect(() => {
    setInsertTarget((tex) => {
      const box = bodyBox.current;
      if (!box) return;
      const at = equationInsertPoint(box.value, box.selectionEnd);
      const before = box.value.slice(0, at);
      const insert = `${before && !/\s$/.test(before) ? ' ' : ''}$${tex}$`;
      applyToBox(box, { from: at, to: at, insert, selectionStart: at + insert.length, selectionEnd: at + insert.length }, (body) => changeRef.current({ body }));
    });
    return () => setInsertTarget(null);
  }, [setInsertTarget]);
  const bodyBox = useRef<HTMLTextAreaElement>(null);
  const leaveBox = useRef(false);
  const titleBox = useRef<HTMLInputElement>(null);
  const stillHere = useStillHere();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [failure, setFailure] = useState('');
  // Once the note is loaded: open it the way the student asked, but only if there is something to
  // look at. Done once, so it never fights them switching views themselves.
  useEffect(() => {
    if (settled.current || status === 'loading' || !draft) return;
    settled.current = true;
    if (status === 'saved' && !opensWriting(getDisplayPrefs().noteStart) && draft.body.trim().length > 0) setPreviewing(true);
  }, [status, draft]);
  const [other, setOther] = useState<Note | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const latest = useRef<Draft | null>(null);
  const version = useRef<number | null>(null);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const conflicted = useRef(false);

  /** Saves one at a time, so a slow save can't land on top of a newer one. */
  const flush = useCallback((force = false) => {
    clearTimeout(timer.current);
    if (!dirty.current || !latest.current) return queue.current;
    const snapshot = latest.current;
    dirty.current = false;
    queue.current = queue.current.then(async () => {
      setStatus('saving');
      try {
        version.current = await saveNote({ id, ...snapshot }, force ? 'force' : version.current);
        conflicted.current = false;
        setOther(null);
        setFailure('');
        setStatus(dirty.current ? 'unsaved' : 'saved');
      } catch (error) {
        dirty.current = true;
        if (error instanceof NoteConflict) {
          conflicted.current = true;
          setOther(error.current);
          setStatus('conflict');
        } else {
          setFailure((error as Error).message);
          setStatus('failed');
        }
      }
    });
    return queue.current;
  }, [id]);

  useEffect(() => {
    let active = true;
    void getNote(id).then(async (note) => {
      if (!note && !allowNew) {
        if (active) setStatus('missing');
        return;
      }
      let defaultTitle = '';
      if (!note) {
        try {
          const attached = start.materialId ? await getMaterial(start.materialId) : undefined;
          const linkedTitle = (recordingName ? numberedLectureTitle(recordingName) : undefined) ?? linkedLectureTitle(attached);
          if (linkedTitle) defaultTitle = linkedTitle;
          else if (start.topicId && start.courseId) {
            const topics = await listTopics(start.courseId);
            defaultTitle = topics.find((topic) => topic.id === start.topicId)?.name ?? '';
          } else if (start.courseId && template?.id === 'lecture') {
            defaultTitle = classNoteTitle(start.courseId, await listNotes());
          }
        } catch { /* Missing context does not stop the student from writing a note. */ }
      }
      // In class right now? The note starts in that course. Otherwise, a student with exactly one
      // course almost always means that one.
      let onlyCourse: string | null = null;
      if (!note && !start.courseId && !start.materialId) {
        try {
          const inUse = (await listCourses()).filter((course) => course.status === 'active');
          onlyCourse = await courseMeetingNow().catch(() => null) ?? (inUse.length === 1 ? inUse[0].id : null);
        } catch { /* leave it unfiled */ }
      }
      if (!active) return;
      const loaded: Draft = note
        ? { title: note.title, body: note.body, courseId: note.courseId, topicId: note.topicId, materialId: note.materialId, page: note.page ?? null }
        : { title: defaultTitle, body: noteTemplateBody(template), ...start, ...(onlyCourse ? { courseId: onlyCourse } : {}) };
      version.current = note?.updatedAt ?? null;
      latest.current = loaded;
      setDraft(loaded);
      setStatus(note ? 'saved' : 'blank');
    }).catch((error: Error) => {
      if (active) {
        setFailure(error.message);
        setStatus('failed');
      }
    });
    return () => {
      active = false;
      // Leaving with an unresolved conflict keeps this version as its own note, so nothing is lost.
      void flush().then(() => {
        const unsaved = latest.current;
        if (!dirty.current || !unsaved || !conflicted.current) return;
        dirty.current = false;
        void saveNote({ id: crypto.randomUUID(), ...unsaved, title: `${unsaved.title || 'Untitled note'} (copy)` }, null);
      });
    };
    // Only reload when a different note opens. Where a new note is filed is read once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => registerNoteEditor(id, flush), [id, flush]);

  useEffect(() => {
    const saveNow = () => { if (document.visibilityState === 'hidden') void flush(); };
    const leave = () => void flush();
    const warn = (event: BeforeUnloadEvent) => { if (dirty.current) event.preventDefault(); };
    document.addEventListener('visibilitychange', saveNow);
    window.addEventListener('pagehide', leave);
    window.addEventListener('beforeunload', warn);
    return () => {
      document.removeEventListener('visibilitychange', saveNow);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('beforeunload', warn);
    };
  }, [flush]);

  const change = (patch: Partial<Draft>) => {
    if (!latest.current) return;
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setDraft(next);
    // A template is only a scaffold, and filing it alone does not create a note.
    if (version.current === null && !dirty.current && (patch.title === undefined && patch.body === undefined)
      && status === 'blank') return;
    dirty.current = true;
    setStatus((current) => (current === 'conflict' ? current : 'unsaved'));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
  };
  changeRef.current = change;

  const { data: courses } = useLive(listCourses);
  const { data: topics } = useLive(() => (draft?.courseId ? listTopics(draft.courseId) : Promise.resolve([])), [draft?.courseId]);
  const { data: file } = useLive(() => (draft?.materialId ? getMaterial(draft.materialId) : Promise.resolve(undefined)), [draft?.materialId]);

  useEffect(() => {
    if (status === 'saved') onFirstSave?.();
  }, [status, onFirstSave]);

  const navigateNoteTool = useNavigate();
  const frame = panel ? 'note-editor note-panel' : 'page note-editor';
  if (status === 'loading') return <p className={panel ? 'muted' : 'page muted'}>Loading…</p>;
  if (status === 'missing') return <div className="page">
    <h1>Note not found</h1>
    <p className="muted">This note may be in Trash or saved on another device.</p>
    <div className="session-actions"><Link className="button primary" to="/notes">Back to Notes</Link><Link className="button" to="/trash">Check Trash</Link></div>
  </div>;
  if (!draft) return <div className={panel ? 'note-panel' : 'page'}><h1>This note couldn't be opened</h1><p className="error" role="alert">{failure}</p><Link className="button" to="/notes">Go to Notes</Link></div>;

  const openTool = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const path = event.currentTarget.hash.slice(1);
    void flush().then(() => { if (stillHere.current && !dirty.current && path) navigateNoteTool(path); });
  };

  const hasRecord = version.current !== null;
  const mightSuggest = !panel && !draft.title.trim() && !draft.topicId && template?.id !== 'lecture' && !linkedLectureTitle(file);
  const titleSuggestion = mightSuggest && hasRecord ? authoredNoteTitle(draft.body) : undefined;
  const sourceText = /^Reading source: ([^\n]+)\n## Study excerpts(?:\n|$)/.exec(draft.body)?.[1];
  const readingSource = safeReadingSource(sourceText);
  const internalSource = savedStudySource(sourceText);
  const reverseSource = /^Study Forge (deck|practice): ([A-Za-z0-9_-]{1,128})(?:\r?\n|$)/.exec(draft.body);
  const studySourceQuery = `/cards/import?reading=1&note=${encodeURIComponent(id)}`;
  return (
    <div className={frame}>
      {!panel && <h1 className="sr-only">Note editor</h1>}
      <header className="viewer-head">
        <div className="note-title-label">
          <label>Title
            <input ref={titleBox} className="note-title" value={draft.title} onChange={(event) => change({ title: event.target.value })} placeholder="Untitled note" />
          </label>
          {/* The line is there from the start, so a suggestion arriving never pushes the note down mid-sentence. */}
          {mightSuggest && (
            <div className="note-title-suggestion">
              {titleSuggestion
                ? <span className="muted" title={titleSuggestion}><strong>Suggested title:</strong> {titleSuggestion}</span>
                : <span className="muted">No title yet. One is suggested here as you write.</span>}
              {titleSuggestion && <button className="button" type="button" onClick={() => {
                change({ title: titleSuggestion });
                titleBox.current?.focus();
              }}>Use suggested title</button>}
            </div>
          )}
        </div>
        <div className="row-actions">
          <span className="muted" role="status" data-testid="save-status">{status === 'blank' && template ? 'Not saved yet. Saves as you type.' : STATUS_TEXT[status]}</span>
          {onClose && (status === 'blank'
            ? <button className="button" type="button" onClick={onClose} data-testid="note-cancel">Cancel</button>
            : <button className="button" type="button" data-testid="note-done" onClick={() => {
              void flush().then(() => { if (!dirty.current) onClose(); });
            }}>Done</button>)}
        </div>
      </header>

      {hasRecord && !panel && citation && <CitedSourcePassage token={citation} text={plainNote(videoStudyText(draft.body))} />}

      {!panel && <VideoLectureTimeline title={draft.title} body={draft.body} onAppend={line =>
        change({ body: `${(latest.current?.body ?? draft.body).trimEnd()}\n${line}` })} />}
      {internalSource && <p className="muted small"><Link to={internalSource}>{savedStudySourceLabel(internalSource)}</Link></p>}
      {reverseSource && <p className="muted small"><Link to={`/${reverseSource[1] === 'deck' ? 'cards' : 'practice'}/${reverseSource[2]}`}>{reverseSource[1] === 'deck' ? 'Open source deck' : 'Open source practice set'}</Link></p>}
      {readingSource && <p className="muted small"><a className="button" href={readingSource} target="_blank" rel="noopener noreferrer">Open reading source</a></p>}

      {status === 'failed' && (
        <div className="error-box" role="alert">
          <strong>This note isn't saved.</strong> Your text is still here. Copy it somewhere safe if this keeps happening. {failure}
          <div><button className="button" onClick={() => void flush()}>Try saving again</button></div>
        </div>
      )}
      {status === 'conflict' && other && (
        <div className="error-box" role="alert" data-testid="note-conflict">
          <strong>This note changed in another tab.</strong> Choose which version to keep. The other version will be replaced.
          <div className="row-actions conflict-actions">
            <button className="button" onClick={() => void flush(true)}>Keep what's on this screen</button>
            <button
              className="button"
              onClick={() => {
                const loaded: Draft = { title: other.title, body: other.body, courseId: other.courseId, topicId: other.topicId, materialId: other.materialId };
                dirty.current = false;
                conflicted.current = false;
                clearTimeout(timer.current);
                version.current = other.updatedAt;
                latest.current = loaded;
                setDraft(loaded);
                setOther(null);
                setStatus('saved');
              }}
            >
              Use the other version
            </button>
          </div>
        </div>
      )}

      <div className="filing">
        <label>{schoolWords().Course}
          <select value={draft.courseId ?? ''} onChange={(event) => change({ courseId: event.target.value || null, topicId: null })}>
            <option value="">No {schoolWords().course}</option>
            {courses?.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
          </select>
        </label>
        {draft.courseId && (
          <label>Topic
            <select value={draft.topicId ?? ''} onChange={(event) => change({ topicId: event.target.value || null })}>
              <option value="">No topic</option>
              {topics?.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
            </select>
          </label>
        )}
      </div>
      {file && !panel && <p>About <Link to={`/files/${file.id}`}>{file.name}</Link>{draft.page ? `, page ${draft.page}` : ''}</p>}
      {panel && draft.page ? <p><button type="button" className="button" onClick={() => window.dispatchEvent(new CustomEvent('study-forge-goto-page', { detail: draft.page }))}>Go to page {draft.page}</button></p> : null}

      <div className="note-mode" role="group" aria-label="View">
        <button type="button" className="button" aria-pressed={!previewing} onClick={() => setPreviewing(false)}>Write</button>
        <button type="button" className="button" aria-pressed={previewing} onClick={() => setPreviewing(true)}>Preview</button>
        {!previewing && <NoteToolbar box={bodyBox} onChange={(body) => change({ body })} onCalculator={calculator.toggle} calculatorOpen={calculator.isOpen} />}
      </div>
      {previewing && <NoteView body={draft.body} />}
      <label className="note-body-label" hidden={previewing}>Your note
        <span className="note-write">{!previewing && <LiveNoteLayer text={draft.body} box={bodyBox} />}<textarea ref={bodyBox} aria-describedby={`${id}-list-help`} onKeyDown={(event) => {
          // Escape lets the next Tab leave the box, so a keyboard is never stuck in a list.
          if (event.key === 'Escape') { leaveBox.current = true; return; }
          if (event.key === 'Tab' && !event.metaKey && !event.ctrlKey && !event.altKey && !leaveBox.current) {
            const box = event.currentTarget;
            const moved = indentList(box.value, box.selectionStart, box.selectionEnd, event.shiftKey);
            if (moved) {
              event.preventDefault();
              if (moved.insert !== box.value.slice(moved.from, moved.to)) applyToBox(box, moved, (body) => change({ body }));
            }
            return;
          }
          if (event.key !== 'Shift') leaveBox.current = false;
          if (event.key === 'Enter' && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey && !event.nativeEvent.isComposing) {
            const box = event.currentTarget;
            const next = continueList(box.value, box.selectionStart, box.selectionEnd);
            if (next) {
              event.preventDefault();
              applyToBox(box, next, (body) => change({ body }));
            }
            return;
          }
          if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
          const kind = event.key.toLowerCase() === 'b' ? 'bold' : event.key.toLowerCase() === 'i' ? 'italic' : null;
          if (kind) {
            event.preventDefault();
            applyFormat(event.currentTarget, kind, (body) => change({ body }));
          }
        }} autoFocus={!hasRecord} className="note-body" value={draft.body} onChange={(event) => change({ body: event.target.value })} /></span>
      </label>
      {!previewing && <p className="muted small note-list-help" id={`${id}-list-help`}>In a list, Tab moves a line in and Shift+Tab moves it back. Press Escape first to leave the box with Tab.</p>}

      {hasRecord && !panel && <section className="note-study-tools" aria-labelledby="note-study-tools-heading" data-testid="note-study-tools">
        <h2 id="note-study-tools-heading">Study this note</h2>
        <div className="session-actions">
          <Link className="button" to={`/planner/rubric-review?note=${encodeURIComponent(id)}`} onClick={openTool}>Check my writing</Link>
          <Link className="button primary" to={`/study/create?note=${encodeURIComponent(id)}`} onClick={openTool}>Make study materials</Link>
          <Link className="button" to={`/study/create?output=learn&note=${encodeURIComponent(id)}`} onClick={openTool}>Learn this note</Link>
          <Link className="button" to={studySourceQuery} onClick={openTool}>Use note outline</Link>
          <Link className="button" to={`/notes/combine?source=${encodeURIComponent(id)}`} onClick={openTool}>Combine with other notes</Link>
          <ReadAloud text={plainNote(videoStudyText(draft.body))} />
        </div>
        <StudyRecap title={draft.title || 'your note'} text={plainNote(videoStudyText(draft.body))} sourcePath={`/notes/${encodeURIComponent(id)}`} />

        {status === 'saved' && draft.body.trim() && <PassageReader key={version.current}
          read={async () => plainNote(videoStudyText(draft.body))}
          sourcePath={`/notes/${encodeURIComponent(id)}`} />}
      </section>}

      {hasRecord && <div className="page-end-actions"><button className="text-button danger-text" onClick={() => setConfirmDelete(true)}>Delete note</button></div>}
      {confirmDelete && (
        <ConfirmDialog
          title="Delete this note?"
          confirmLabel="Delete note"
          onCancel={() => setConfirmDelete(false)}
          onConfirm={async () => {
            setConfirmDelete(false);
            dirty.current = false;
            clearTimeout(timer.current);
            try {
              await queue.current;
              await deleteNote(id);
              if (stillHere.current) onDeleted({ courseId: draft.courseId });
            } catch (error) {
              setFailure((error as Error).message);
              setStatus('failed');
            }
          }}
        >
          <p>It goes to Trash, where you can restore it.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

/** A note on its own page, at /notes/:id. A new one is filed from the address it was opened with. */
export function NoteEditorPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { pathname, state } = useLocation();
  const allowNew = state?.newNote === true;
  const clearNew = useCallback(() => {
    // Clear only this entry's draft flag. A router navigation could race with Done going back.
    const current = window.history.state;
    if (allowNew && current?.usr?.newNote === true && window.location.hash.split('?')[0] === '#' + pathname) {
      window.history.replaceState({ ...current, usr: null }, '');
    }
  }, [allowNew, pathname]);
  return (
    <NoteEditor
      key={id}
      id={id}
      allowNew={allowNew}
      onFirstSave={clearNew}
      template={params.getAll('template').length === 1 ? findNoteTemplate(params.get('template')) : undefined}
      citation={params.getAll('cite').length === 1 ? params.get('cite') ?? undefined : undefined}
      start={{ courseId: params.get('course'), topicId: params.get('topic'), materialId: params.get('file') }}
      onDeleted={({ courseId }) => navigate(courseId ? `/courses/${courseId}` : '/notes', { replace: true })}
      onClose={() => {
        // Back to wherever the note was opened from; straight to Notes if it was opened directly.
        if (window.history.state && window.history.state.idx > 0) navigate(-1);
        else navigate('/notes', { replace: true });
      }}
    />
  );
}
