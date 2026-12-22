import { courseExample } from '../data/courseExamples';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { AddFiles } from '../components/AddFiles';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { GradesSection } from './GradesSection';
import { CourseContacts } from '../components/CourseContacts';
import { CourseOverview } from '../components/CourseOverview';
import { NoteTemplatePicker } from '../components/NoteTemplatePicker';
import { CourseTemplateTools } from '../components/CourseTemplates';
import { MaterialList } from '../components/MaterialList';
import { SaveLinkForm } from '../components/SaveLinkForm';
import { NewNoteButton, NoteList } from '../components/NoteList';
import { listPlannerItems } from '../data/planner';
import { isDone } from '../data/plannerRules';
import { listGradeCategories } from '../data/grades';
import { listNotes } from '../data/notes';
import { isBuiltTopicNote } from '../data/topicNotes';
import { useStillHere } from '../components/useStillHere';
import { groupTopics } from '../data/courseRules';
import { COURSE_KINDS, isCourseKind, type CourseKind } from '../data/courseKinds';
import { createTopic, getCourse, listAllResourceLinks, listTopics, materialsForCourse, moveTopic, setCourseStatus, setTopicStatus, topicWithin, updateCourse, updateTopic } from '../data/store';
import type { Material, Note, Topic } from '../data/types';
import { useLive } from '../data/useLive';
import { useDisplayPrefs } from '../data/displayPrefs';
import { dayLabel, meetsOnDay, tidyMeetsOn, useSchool, useSchoolWords, suggestTermName } from '../data/schoolLevel';
import { daysForCourse, getTimetable, timetableUsed } from '../data/timetable';

/** Set once a student asks to see every section, so their next course opens that way too. */
const FULL_KEY = 'study-forge-full-course';

export function CourseDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const stillHere = useStillHere();
  // Read with the other hooks, never after a return, so the day checkboxes can't silently vanish.
  const school = useSchool();
  const words = useSchoolWords();
  const { rotation } = school;
  const simple = useDisplayPrefs().workspaceView === 'simple';
  const [topicName, setTopicName] = useState('');
  const [topicAdded, setTopicAdded] = useState('');
  const arrived = useLocation().state as { justCreated?: boolean; savedWork?: { id: string; title: string } } | null;
  const justCreated = Boolean(arrived?.justCreated);
  const [everything, setEverything] = useState(() => { try { return localStorage.getItem(FULL_KEY) === 'yes'; } catch { return false; } });
  const [topicHeading, setTopicHeading] = useState('');
  const [editingCourse, setEditingCourse] = useState(false);
  const [failure, setFailure] = useState('');
  const { data, error } = useLive(async () => {
    const [course, topics, archivedTopics, materials, links, notes, timetable] = await Promise.all([
      getCourse(id), listTopics(id), listTopics(id, 'archived'), materialsForCourse(id), listAllResourceLinks(), listNotes(), getTimetable(),
    ]);
    const categories = await listGradeCategories(id);
    return {
      categories,
      timetable,
      course,
      topics,
      archivedTopics,
      // Everything filed here, plus anything also added here from elsewhere.
      materials,
      links,
      notes: notes.filter((note) => note.courseId === id),
    };
  }, [id]);

  const { data: planner, error: plannerError } = useLive(listPlannerItems);
  const assignments = (planner ?? []).filter(item => item.courseId === id && item.type === 'Assignment' && !item.hiddenFromList)
    .sort((a, b) => Number(isDone(a)) - Number(isDone(b)) || (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || a.title.localeCompare(b.title));
  if (error) return <div className="page"><p className="error" role="alert">This course couldn't be loaded. {error.message}</p></div>;
  if (!data) return <p className="page muted">Loading…</p>;
  const { timetable, course, topics, archivedTopics, materials, links, notes } = data;
  if (!course) return <div className="page"><h1>This {words.course} doesn't exist</h1><Link to="/courses">Go to {words.Courses}</Link></div>;

  const attempt = async (action: () => Promise<void>) => {
    setFailure('');
    // The "Added …" note is only about the last thing done; any other change clears it.
    setTopicAdded('');
    try {
      await action();
    } catch (problem) {
      setFailure(`That didn't work. ${(problem as Error).message}`);
    }
  };
  const leave = (action: () => Promise<void>) => void attempt(async () => {
    await action();
    if (stillHere.current) navigate('/courses', { replace: true });
  });
  const placeOf = (material: Material) => topicWithin(material, links, course.id);
  const loose = materials.filter((material) => !placeOf(material));
  const groups = groupTopics(topics);

  const ready = course.status === 'active';
  // A new course shows three ways to start. Everything else appears once something is in it, or on request.
  const starting = ready && !everything && !editingCourse && planner !== undefined && materials.length + links.filter((link) => link.courseId === course.id).length + notes.length + topics.length
    + archivedTopics.length + data.categories.length + (course.contacts?.length ?? 0) === 0 && !planner.some((item) => item.courseId === course.id);
  const courseTopicNotes = notes.filter(isBuiltTopicNote);
  const classNotes = notes.filter(note => !note.topicId && !isBuiltTopicNote(note));
  const courseQuery = new URLSearchParams({ course: course.id }).toString();
  const jump = (section: string) => {
    const heading = document.getElementById(section);
    if (!heading) return;
    heading.tabIndex = -1;
    heading.scrollIntoView({ block: 'start', behavior: 'auto' });
    heading.focus({ preventScroll: true });
  };
  const destinations = [
    { id: 'course-assignments', title: 'Assignments', detail: planner ? `${assignments.filter(item => !isDone(item)).length} open` : 'Planner' },
    { id: 'course-contacts', title: 'Contacts', detail: `${course.contacts?.length ?? 0} saved` },
    { id: 'course-files', title: 'Files', detail: `${materials.length} saved` },
    { id: 'course-notes', title: 'Notes', detail: `${notes.length} written` },
    { id: 'course-topics', title: 'Topics', detail: `${topics.length} active` },
    { id: 'course-study-tools', title: 'Study tools', detail: 'Practice and review' },
    { id: 'grades-heading', title: school.level === 'elementary' ? 'Class progress' : 'Grades', detail: 'Recorded results' },
  ];

  const lifecycleActions = <>
    {course.status === 'archived'
      ? <button className="button" onClick={() => void attempt(() => setCourseStatus(course.id, 'active'))}>Put back in use</button>
      : <button className="button" onClick={() => leave(() => setCourseStatus(course.id, 'archived'))}>Archive {words.course}</button>}
    <button className="button danger-text" onClick={() => leave(() => setCourseStatus(course.id, 'trashed'))}>Move to Trash</button>
  </>;

  return (
    <div className="page" style={{ '--spine': course.color } as React.CSSProperties}>
      <Breadcrumbs trail={[{ label: words.Courses, to: '/courses' }, { label: course.name }]} />
      <header className="course-head">
        <div>
          <h1>{course.name}</h1>
          {course.code && <p className="muted">{course.code}</p>}
          {course.term && <p className="muted">{course.term}</p>}
          {course.status === 'archived' && <p className="muted">Archived. Everything in it is kept, and it stays searchable.</p>}
        </div>
        <div className="head-actions">
          <button className="button" onClick={() => setEditingCourse(!editingCourse)}>{editingCourse ? 'Close' : `Edit ${words.course}`}</button>
        </div>
      </header>
      {arrived?.savedWork && <p className="notice" role="status" data-testid="work-saved">Saved “{arrived.savedWork.title}”. <Link to={`/planner/${encodeURIComponent(arrived.savedWork.id)}`}>Add instructions, a rubric or steps</Link></p>}
      {justCreated && <p className="notice" role="status" data-testid="course-created">
        {words.Course} created. {starting ? 'Start with any of these.' : 'Next, add a topic, an assignment, or your first files below.'}
      </p>}
      {starting && <section className="course-start" aria-labelledby="course-start" data-testid="course-start">
        <h2 id="course-start">Three ways to start</h2>
        <ol className="course-start-steps">
          <li className="dash-card"><h3>Add your files</h3><p className="muted">Slides, readings, handouts or a syllabus.</p><AddFiles courseId={course.id} /></li>
          <li className="dash-card"><h3>Add what’s due</h3><p className="muted">An assignment needs only a name and a date.</p><Link className="button primary" to={`/planner/new?course=${encodeURIComponent(course.id)}&setup=1`}>Add assignment</Link></li>
          <li className="dash-card"><h3>{school.level === 'elementary' ? 'Write a note' : 'Record or take notes'}</h3><p className="muted">{school.level === 'elementary' ? 'Keep what you learned in class.' : 'Capture class while it happens.'}</p>
            <div className="session-actions">{school.level !== 'elementary' && <Link className="button primary" to={`/record?${courseQuery}`}>Record a lecture</Link>}<NewNoteButton courseId={course.id} /></div></li>
        </ol>
        <p className="course-start-all"><button className="button" type="button" onClick={() => { setEverything(true); try { localStorage.setItem(FULL_KEY, 'yes'); } catch { /* Shown for now. */ } }}>Show every section</button></p>
        <p className="muted small course-start-all">Grades, topics, contacts and more. They also appear by themselves as you add things.</p>
      </section>}
      {!starting && <nav className="course-shortcuts" aria-label={`In this ${words.course}`}>
        {destinations.map(item => <button type="button" key={item.id} onClick={() => jump(item.id)}>
          <strong>{item.title}</strong><span aria-hidden="true">{item.detail}</span>
        </button>)}
      </nav>}
      {!starting && course.status === 'active' && <div className="session-actions">
        <Link className="button" to={`/record?${courseQuery}`}>Record a lecture</Link>
        <Link className="button" to={`/study/create?course=${encodeURIComponent(course.id)}`}>Create from study materials</Link>
      </div>}
      {ready && <CourseOverview courseId={course.id} planner={planner ?? []} notes={notes} materials={materials} />}
      {failure && <p className="error" role="alert">{failure}</p>}

      {editingCourse && (
        <form
          className="stack-form"
          data-testid="edit-course"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            void attempt(async () => {
              await updateCourse(course.id, {
                name: String(form.get('name') ?? ''),
                code: String(form.get('code') ?? course.code),
                term: String(form.get('term') ?? ''),
                // '' is a real answer — "not saying" — and clears it, rather than being ignored.
                kind: isCourseKind(form.get('kind')) ? (form.get('kind') as CourseKind) : '',
                ...(rotation
                  ? {
                      meetsOn: tidyMeetsOn(
                        Array.from({ length: rotation.length }, (_, day) => day).filter((day) => form.get(`day-${day}`) !== null),
                        rotation.length,
                      ),
                    }
                  : {}),
              });
              setEditingCourse(false);
            });
          }}
        >
          <label>{school.level === 'elementary' ? 'Subject' : words.Course} name<input name="name" defaultValue={course.name} required /></label>
          {((school.level === 'college' || school.level === 'high') || course.code) && (
            <label>{words.Course} code<input name="code" defaultValue={course.code} placeholder={school.level === 'college' ? 'BIO 101' : 'ALG 1'} /></label>
          )}
          {/*
            Optional, and never guessed from the name. All it does is suggest what to call the
            level below this course when you write a lesson — a class has chapters, software has
            lessons, an exam has sections — so you are not correcting the same word every time.
          */}
          <label>What this is
            <select name="kind" defaultValue={course.kind ?? ''}>
              <option value="">Not saying</option>
              {COURSE_KINDS.map((kind) => <option key={kind.value} value={kind.value}>{kind.label} — {kind.example}</option>)}
            </select>
          </label>
          <label>
            {words.Term}
            <input name="term" defaultValue={course.term} placeholder={suggestTermName(school.termKind)} />
          </label>
          <p className="muted small">Leave the {words.term} empty if none applies. {words.Courses} are grouped by {words.term} on the {words.Courses} page.</p>
          {rotation && timetableUsed(timetable) && timetable && (
            <p className="muted small" data-testid="days-from-schedule">
              Days this class meets:{' '}
              <b>{daysForCourse(timetable, course.id).map((day) => dayLabel(rotation, day)).join(', ') || 'not in your schedule yet'}</b>.
              {' '}This comes from Calendar → My Schedule, so you only need to set it in one place.
            </p>
          )}
          {rotation && !timetableUsed(timetable) && (
            <fieldset className="meets-on" data-testid="meets-on">
              <legend>Days this class meets</legend>
              <div className="meets-on-days">
                {Array.from({ length: rotation.length }, (_, day) => (
                  <label key={day} className="check-line">
                    <input type="checkbox" name={`day-${day}`} defaultChecked={meetsOnDay(course.meetsOn, day)} />
                    {dayLabel(rotation, day)}
                  </label>
                ))}
              </div>
              <p className="muted small">
                Leave every day ticked if this class meets every day. If your schedule drops a period each day, untick
                the day this class doesn't meet.
              </p>
            </fieldset>
          )}
          <button className="button" type="submit">Save {words.course}</button>
        </form>
      )}
      {editingCourse && <CourseTemplateTools courseId={course.id} courseName={course.name} />}

      {!starting && <>
      <section aria-labelledby="course-assignments">
        <h2 id="course-assignments">Assignments</h2>
        {course.status === 'active' && <p><Link className="button" to={`/planner/new?course=${encodeURIComponent(course.id)}&setup=1`}>Add assignment</Link></p>}
        {plannerError && <p role="alert">This {words.course}’s assignments could not be loaded.</p>}
        {assignments.length
          ? <ul className="plain-list">{assignments.slice(0, 8).map(item => <li key={item.id}><Link to={`/planner/${encodeURIComponent(item.id)}`}>{item.title}</Link></li>)}</ul>
          : planner && <p className="muted">No assignments yet.</p>}
        <p><Link className="button" to={`/planner?course=${course.id}`}>All assignments and exams</Link></p>
      </section>

      <CourseContacts key={course.id} course={course} />

      <section aria-labelledby="course-files">
        <h2 id="course-files">Files</h2>
        <AddFiles courseId={course.id} />
        <div className="file-more">
        {course.status === 'active' && (school.level === 'high' || school.level === 'college') && <Link className="button" to={`/planner?course=${course.id}&syllabus=1`}>Upload Syllabus</Link>}
        <details className="link-adder">
          <summary>Save a link</summary>
          <SaveLinkForm courseId={course.id} />
        </details>
        </div>
        {loose.length > 0
          ? <MaterialList materials={loose} />
          : topics.length === 0 && <p className="muted">No files yet.</p>}
      </section>

      <section aria-labelledby="course-notes">
        <h2 id="course-notes">Notes</h2>
        <div className="session-actions">
          <NewNoteButton courseId={course.id} />
          {ready && <NoteTemplatePicker courseId={course.id} />}
          {ready && <Link className="button" to={`/notes/topic?${courseQuery}`}>Make topic notes</Link>}
        </div>
        {classNotes.length > 0 && <div><h3>Class and other notes</h3><NoteList notes={classNotes} /></div>}
        {courseTopicNotes.length > 0 && <div><h3>Topic notes</h3><NoteList notes={courseTopicNotes} /></div>}
        {!notes.length && <p className="muted">No notes yet.</p>}
      </section>

      <section aria-labelledby="course-study-tools">
        <h2 id="course-study-tools">Learn and review</h2>
        <div className="session-actions">
          <Link className="button" to={`/study?${courseQuery}`}>Study and saved lessons</Link>
          <Link className="button" to={`/cards?${courseQuery}`}>Flashcards</Link>
          <Link className="button" to={`/practice?${courseQuery}`}>Practice</Link>
          <Link className="button" to={`/calendar?${courseQuery}`}>Calendar</Link>
          <Link className="button" to={`/settings/install?${courseQuery}&go=offline-packs`}>Offline study packs</Link>
        </div>
      </section>

      <GradesSection courseId={course.id} canUploadSyllabus={course.status === 'active'} />

      <section aria-labelledby="course-topics">
        <h2 id="course-topics">Topics</h2>
        <form
          className="inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!topicName.trim()) return;
            void attempt(async () => {
              const name = topicName.trim();
              await createTopic(course.id, topicName, topicHeading);
              setTopicName('');
              // Say it worked: the new topic is added further down, often below the screen's edge.
              setTopicAdded(name);
            });
          }}
        >
          <label>New topic<input value={topicName} onChange={(event) => setTopicName(event.target.value)} placeholder={courseExample(course.name).topic} /></label>
          <label>Under heading<input value={topicHeading} onChange={(event) => setTopicHeading(event.target.value)} placeholder={courseExample(course.name).unit} list="course-headings" /></label>
          <button className="button" type="submit">Add topic</button>
        </form>
        {topicAdded && <p className="muted small" role="status" data-testid="topic-added">Added “{topicAdded}” below. Add files or a note to it there.</p>}
        <datalist id="course-headings">
          {[...new Set(topics.map((topic) => topic.heading).filter(Boolean))].map((heading) => <option key={heading} value={heading} />)}
        </datalist>
        <p className="muted small">A heading is yours to name: Chapter 1, Week 3, Unit 2, Module A — whatever your course uses. Leave it empty to keep a topic ungrouped.</p>

        {groups.map((group) => (
          <div key={group.heading || 'ungrouped'} className="topic-group" data-testid={`group-${group.heading || 'ungrouped'}`}>
            {group.heading && <h3 className="topic-heading">{group.heading}</h3>}
            {group.topics.map((topic, index) => (
              <TopicCard
                key={topic.id}
                topic={topic}
                index={index}
                last={index === group.topics.length - 1}
                course={course.id}
                materials={materials}
                placeOf={placeOf}
                notes={notes}
                attempt={attempt}
              />
            ))}
          </div>
        ))}
      </section>

      {archivedTopics.length > 0 && (
        <section aria-labelledby="archived-topics" data-testid="archived-topics">
          <h2 id="archived-topics">Archived topics</h2>
          <p className="muted">Put away but kept. Their files and notes are still in this course.</p>
          <ul className="plain-list">
            {archivedTopics.map((topic) => (
              <li key={topic.id}>
                {topic.name}
                <button className="text-button" onClick={() => void attempt(() => setTopicStatus(topic.id, 'active'))} aria-label={`Put topic ${topic.name} back in use`}>Put back in use</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      </>}

      {/* Archive and Move to Trash sit at the end, not first thing on a brand-new course. */}
      <section className="course-lifecycle" aria-label={`${words.Course} options`}>
        {simple && ready ? <details className="course-management">
          <summary className="button">More {words.course} options</summary>
          <div className="head-actions course-management-actions">{lifecycleActions}</div>
        </details> : <div className="head-actions">{lifecycleActions}</div>}
      </section>
    </div>
  );
}

function TopicCard({ topic, index, last, course, materials, placeOf, notes, attempt }: {
  topic: Topic;
  index: number;
  last: boolean;
  course: string;
  materials: Material[];
  placeOf: (material: Material) => string | null;
  notes: Note[];
  attempt: (action: () => Promise<void>) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const files = materials.filter((material) => placeOf(material) === topic.id);
  return (
    <article className="topic">
      <header>
        <h4>{topic.name}</h4>
        {/* Eight buttons on every topic was too many: arranging, renaming and removing sit under Options. */}
        <details className="topic-options">
          <summary className="text-button" aria-label={`Options for topic ${topic.name}`}>Options</summary>
          <span className="head-actions">
          <button className="text-button" disabled={index === 0} onClick={() => void attempt(() => moveTopic(topic.id, 'up'))} aria-label={`Move topic ${topic.name} up`}>Up</button>
          <button className="text-button" disabled={last} onClick={() => void attempt(() => moveTopic(topic.id, 'down'))} aria-label={`Move topic ${topic.name} down`}>Down</button>
          <button className="text-button" onClick={() => setEditing(!editing)} aria-label={`Rename topic ${topic.name}`}>{editing ? 'Close' : 'Rename'}</button>
          <button className="text-button" onClick={() => void attempt(() => setTopicStatus(topic.id, 'archived'))} aria-label={`Archive topic ${topic.name}`}>Archive</button>
          <button className="text-button danger-text" onClick={() => void attempt(() => setTopicStatus(topic.id, 'trashed'))} aria-label={`Move topic ${topic.name} to Trash`}>Move to Trash</button>
          </span>
        </details>
      </header>
      {editing && (
        <form
          className="inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            void attempt(async () => {
              await updateTopic(topic.id, { name: String(form.get('name') ?? ''), heading: String(form.get('heading') ?? '') });
              setEditing(false);
            });
          }}
        >
          <label>Topic name<input name="name" defaultValue={topic.name} required /></label>
          <label>Under heading<input name="heading" defaultValue={topic.heading} placeholder="Chapter 1" list="course-headings" /></label>
          <button className="button" type="submit">Save topic</button>
        </form>
      )}
      <AddFiles courseId={course} topicId={topic.id} />
      {files.length > 0 && <MaterialList materials={files} />}
      <div className="topic-note"><NewNoteButton courseId={course} topicId={topic.id} label="New note for this topic" /></div>
      {notes.some((note) => note.topicId === topic.id) && <NoteList notes={notes.filter((note) => note.topicId === topic.id)} />}
    </article>
  );
}
