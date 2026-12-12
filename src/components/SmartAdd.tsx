import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { getMaterial, listCourses, listTopics } from '../data/store';
import { getNote } from '../data/notes';
import { getPlannerItem } from '../data/planner';
import { useSchoolWords } from '../data/schoolLevel';
import { useLive } from '../data/useLive';
import { lastPlace, rememberPlace } from '../data/addPlace';
import { ADD_CHOICES, ADD_GROUPS, destination, suggestPlace, type AddKind, type Place } from '../data/smartAddRules';
import { QuickTodo } from './QuickTodo';
import { setTodoPanelOpen } from './TodoPanel';
import { AddFiles } from './AddFiles';
import { SaveLinkForm } from './SaveLinkForm';
import { NewNoteButton } from './NoteList';

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

/** Smart Add. One button that starts anything, from wherever the student already is. */
export function SmartAdd() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="icon-button" data-tour="smart-add" aria-label="Add" title="Add" onClick={() => setOpen(true)}><PlusIcon /></button>
      {open && <SmartAddDialog onClose={() => setOpen(false)} />}
    </>
  );
}

async function contextualPlace(pathname: string, search: string): Promise<Place | null> {
  const params = new URLSearchParams(search);
  const listed = params.get('course');
  // The current saved resource is a better default than a place used on a previous screen.
  const resource = /^(?:\/(files|notes|planner))\/([A-Za-z0-9_-]{1,180})$/u.exec(pathname);
  if (resource) {
    const [, kind, id] = resource;
    if (kind === 'files') {
      const item = await getMaterial(id);
      if (item?.status === 'active' && item.courseId) return { courseId: item.courseId, topicId: item.topicId };
    } else if (kind === 'notes') {
      const item = await getNote(id);
      if (item?.courseId) return { courseId: item.courseId, topicId: item.topicId };
    } else {
      const item = await getPlannerItem(id);
      if (item?.courseId) return { courseId: item.courseId, topicId: null };
    }
  }
  return listed ? { courseId: listed, topicId: params.get('topic') } : null;
}

function SmartAddDialog({ onClose }: { onClose: () => void }) {
  const words = useSchoolWords();
  const ref = useRef<HTMLDialogElement>(null);
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const { data, error, loading } = useLive(async () => {
    const [courses, context] = await Promise.all([listCourses(), contextualPlace(pathname, search).catch(() => null)]);
    const remembered = lastPlace();
    const initial = suggestPlace({ pathname, context, courses, remembered, topics: [] });
    const topics = initial.courseId ? await listTopics(initial.courseId) : [];
    return { courses, suggested: suggestPlace({ pathname, context, courses, remembered, topics }) };
  }, [pathname, search]);
  const [chosen, setChosen] = useState<AddKind | null>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const here: Place = place ?? data?.suggested ?? { courseId: null, topicId: null };
  const { data: topicChoices } = useLive(() => (here.courseId ? listTopics(here.courseId) : Promise.resolve([])), [here.courseId]);
  const topics = (topicChoices ?? []).filter(topic => topic.courseId === here.courseId && topic.status === 'active');

  const openedAt = useRef(pathname);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  // Anything that takes the student to another screen has finished with this dialog.
  useEffect(() => {
    if (pathname !== openedAt.current) onClose();
  }, [pathname, onClose]);
  const update = (next: Place) => { setPlace(next); rememberPlace(next); };

  const start = (kind: AddKind) => {
    if (loading) return;
    rememberPlace(here);
    const to = destination(kind, here);
    if (!to) { setChosen(kind); return; }
    onClose();
    navigate(to);
  };

  const chosenLabel = ADD_CHOICES.find((choice) => choice.kind === chosen)?.label ?? '';

  return (
    <dialog ref={ref} className="dialog add-dialog quick-tools-dialog" aria-labelledby="add-title" onCancel={onClose}>
      <h2 id="add-title">{chosen ? `Add a ${chosenLabel.toLowerCase()}` : 'Add to Study Forge'}</h2>
      <div className="add-place">
        <label>
          File under
          <select
            aria-label="File under"
            value={here.courseId ?? ''}
            onChange={(event) => update({ courseId: event.target.value || null, topicId: null })}
          >
            <option value="">No {words.course}</option>
            {(data?.courses ?? []).map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
          </select>
        </label>
        {here.courseId && topics.length > 0 && (
          <label>
            Topic
            <select aria-label="Topic" value={here.topicId ?? ''} onChange={(event) => update({ ...here, topicId: event.target.value || null })}>
              <option value="">No topic</option>
              {topics.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
            </select>
          </label>
        )}
        <p className="muted" role="status">{loading ? 'Finding the current class or course…'
          : error ? 'Courses couldn’t be loaded. You can still add without filing under one.'
            : here.courseId ? 'Change the suggested course or topic if needed.' : 'Choose a place now, or leave it unfiled.'}</p>
      </div>

      {!chosen && (
        <div className="quick-tools-groups">
          {ADD_GROUPS.map(group => <section className="quick-tools-group" key={group.label} aria-label={group.label}>
            <h3>{group.label}</h3>
            <ul className="add-kinds">
              {group.kinds.map(kind => {
                const choice = ADD_CHOICES.find(item => item.kind === kind)!;
                return <li key={choice.kind}>
                  <button type="button" className="add-kind" onClick={() => start(choice.kind)}
                    disabled={loading || (choice.needsCourse && !here.courseId)}>
                    <strong>{choice.kind === 'course' ? words.Course : choice.label}</strong>
                    <span className="muted">{choice.needsCourse && !here.courseId ? `Choose a ${words.course} first.` : choice.kind === 'course' ? `Start a new ${words.course}.` : choice.hint}</span>
                  </button>
                </li>;
              })}
            </ul>
          </section>)}
        </div>
      )}

      {chosen === 'todo' && <QuickTodo courseId={here.courseId} />}
      {chosen === 'file' && <AddFiles courseId={here.courseId} topicId={here.topicId} />}
      {chosen === 'link' && <SaveLinkForm courseId={here.courseId} topicId={here.topicId} />}
      {chosen === 'note' && (
        <p className="add-note">
          <NewNoteButton courseId={here.courseId} topicId={here.topicId} label="Write the note" primary />
        </p>
      )}

      <div className="dialog-actions">
        {chosen
          ? <button className="button" onClick={() => setChosen(null)}>Add something else</button>
          // On a phone the top bar has no room for the to-do button, so the list opens from here.
          : <button className="button smart-add-open-todo" data-testid="open-todo-list" onClick={() => { setTodoPanelOpen(true); onClose(); }}>Open my to-do list</button>}
        <button className="button" onClick={onClose}>Done</button>
      </div>
    </dialog>
  );
}
