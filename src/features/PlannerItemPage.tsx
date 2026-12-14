import { useSchoolWords } from '../data/schoolLevel';
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { dropPlannerDraft, keepPlannerDraft, otherNewDraft, readPlannerDraft, type PlannerDraft } from '../data/plannerDraft';
import './PlannerItemPage.css';
import { LinkedFiles } from '../components/RelatedWork';
import { AssignmentSteps } from '../components/AssignmentSteps';
import { AssignmentRubrics } from '../components/AssignmentRubrics';
import { AssignmentDirectionsFiles } from '../components/AssignmentDirectionsFiles';
import { getNote } from '../data/notes';
import { formatStamp, isMomentNote } from '../data/momentRules';
import { assignmentGoogleFile } from '../data/assignmentGoogleFile';
import { AssignmentSourceReview } from '../components/AssignmentSourceReview';
import { AssignmentImportDraft } from '../components/AssignmentImportDraft';
import { assignmentDetails, assignmentSource } from '../data/assignmentImportRules';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useStillHere } from '../components/useStillHere';
import { deletePlannerItem, getPlannerItem, listPlannerItems, savePlannerItem } from '../data/planner';
import { isValidDate, sectionsOf } from '../data/plannerRules';
import { getMaterial, listCourses } from '../data/store';
import { PLANNER_PRIORITIES, PLANNER_STATUSES, PLANNER_TYPES, type PlannerItem, type PlannerPriority, type PlannerStatus, type PlannerType } from '../data/types';
import { useLive } from '../data/useLive';
import { listGradeCategories } from '../data/grades';

/** Each Add button's form, and each saved item, is its own form with its own unfinished text. */
export function PlannerItemPage() {
  const { id = '' } = useParams();
  const { search } = useLocation();
  const form = id === 'new' ? `new${search}` : id;
  const [starts, setStarts] = useState(0);
  return <PlannerItemForm key={`${form} ${starts}`} form={form} onStartOver={() => setStarts(starts + 1)} />;
}

function PlannerItemForm({ form, onStartOver }: { form: string; onStartOver: () => void }) {
  const words = useSchoolWords();
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const isNew = id === 'new';
  const lectureNoteId = isNew ? params.get('lectureNote') : null;
  const setupFromCourse = isNew && params.get('setup') === '1';
  const importing = isNew && params.get('import') === '1';
  const importHeading = useRef<HTMLHeadingElement>(null);
  const [reviewing, setReviewing] = useState(false);
  const [importDateNote, setImportDateNote] = useState('');
  const navigate = useNavigate();
  const stillHere = useStillHere();
  const newId = useRef(crypto.randomUUID());
  const dirty = useRef(false);
  const [hasDraft, setHasDraft] = useState(false);
  const [restored, setRestored] = useState(false);
  const [otherDraft] = useState(() => (isNew ? otherNewDraft(form) : null));
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  const problemsRef = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState(isNew);
  const [missing, setMissing] = useState(false);
  const [createdAt, setCreatedAt] = useState<number | undefined>();
  const [title, setTitle] = useState('');
  const [courseId, setCourseId] = useState(params.get('course') ?? '');
  const [type, setType] = useState<PlannerType>('Assignment');
  const [dueDate, setDueDate] = useState(params.get('date') ?? '');
  const [dueTime, setDueTime] = useState('');
  const [status, setStatus] = useState<PlannerStatus>('Not Started');
  const [priority, setPriority] = useState<PlannerPriority>('Normal');
  const [estimate, setEstimate] = useState('');
  const [points, setPoints] = useState('');
  const [earned, setEarned] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [details, setDetails] = useState('');
  const [googleWork, setGoogleWork] = useState('');
  const [lectureMoment, setLectureMoment] = useState<PlannerItem['lectureMoment']>();
  const [section, setSection] = useState('');
  const [goalTarget, setGoalTarget] = useState('');
  const [goalUnit, setGoalUnit] = useState('');
  const [goalDone, setGoalDone] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const { data: courses } = useLive(listCourses);
  const linkedCourse = courses?.find(course => course.id === courseId);
  // The sections already in use, so the same one is offered rather than retyped and misspelt.
  const { data: everyItem } = useLive(listPlannerItems);
  const sectionNames = sectionsOf(everyItem ?? []);
  // The grading categories of whichever course this belongs to.
  const { data: categoryList } = useLive(
    () => (courseId ? listGradeCategories(courseId) : Promise.resolve([])),
    [courseId],
  );
  const categories = categoryList ?? [];
  const workLink = assignmentGoogleFile(googleWork);
  const source = assignmentSource(/^Source: (https:\/\/[^\s]+)\s*$/m.exec(details)?.[1] ?? '');

  useLayoutEffect(() => {
    if (!loaded) return;
    const heading = importHeading.current;
    heading?.closest('main')?.scrollTo(0, 0);
    heading?.focus({ preventScroll: true });
  }, [loaded, id, importing]);

  useEffect(() => {
    if (importing && reviewing) importHeading.current?.focus();
  }, [importing, reviewing]);

  useEffect(() => {
    if (!lectureNoteId) return;
    let active = true;
    void (async () => {
      const note = await getNote(lectureNoteId);
      if (!note || !isMomentNote(note) || !note.materialId) return;
      const file = await getMaterial(note.materialId);
      if (!active || !file || file.status === 'trashed') return;
      setLectureMoment({ materialId: file.id, atMs: note.atMs });
      if (dirty.current) return;
      const body = note.body.trim();
      const first = body.split('\n').find(line => line.trim())?.trim();
      setTitle(first ? 'Follow up: ' + first.slice(0, 120) : 'Review lecture moment');
      setDetails(body);
      setCourseId(file.courseId ?? '');
    })().catch(() => undefined);
    return () => { active = false; };
  }, [lectureNoteId]);

  const fillFrom = (draft: PlannerDraft) => {
    dirty.current = true;
    setHasDraft(true);
    setRestored(true);
    setTitle(draft.title);
    setCourseId(draft.courseId);
    setType(draft.type as PlannerType);
    setDueDate(draft.dueDate);
    setDueTime(draft.dueTime);
    setStatus(draft.status as PlannerStatus);
    setPriority(draft.priority as PlannerPriority);
    setEstimate(draft.estimate);
    setPoints(draft.points);
    setEarned(draft.earned);
    setCategoryId(draft.categoryId);
    setDetails(draft.details);
    setGoogleWork(draft.googleWork);
    setSection(draft.section);
    setGoalTarget(draft.goalTarget);
    setGoalUnit(draft.goalUnit);
    setGoalDone(draft.goalDone);
    if (importing) setReviewing(true);
  };

  // Once, for a new item: whatever was typed here before the student left comes back.
  useLayoutEffect(() => {
    const kept = isNew ? readPlannerDraft(form) : null;
    if (kept) fillFrom(kept);
  }, []);

  useEffect(() => {
    if (!hasDraft || !dirty.current) return;
    keepPlannerDraft(form, { title, courseId, type, dueDate, dueTime, status, priority, estimate, points, earned, categoryId, details, googleWork, section, goalTarget, goalUnit, goalDone });
  }, [form, hasDraft, title, courseId, type, dueDate, dueTime, status, priority, estimate, points, earned, categoryId, details, googleWork, section, goalTarget, goalUnit, goalDone]);

  /** Nothing typed here is wanted any more: it was saved, or the student chose to let it go. */
  const letGo = () => {
    dirty.current = false;
    setHasDraft(false);
    dropPlannerDraft(form);
  };

  useEffect(() => {
    if (isNew) return;
    let active = true;
    void getPlannerItem(id).then((item) => {
      if (!active) return;
      if (!item) {
        setMissing(true);
      } else {
        setTitle(item.title);
        setCourseId(item.courseId ?? '');
        setType(item.type);
        setDueDate(item.dueDate);
        setDueTime(item.dueTime);
        setStatus(item.status);
        setPriority(item.priority);
        setEstimate(item.estimateHours === null ? '' : String(item.estimateHours));
        setPoints(item.points === null ? '' : String(item.points));
        setEarned(item.earnedPoints === null ? '' : String(item.earnedPoints));
        setCategoryId(item.categoryId ?? '');
        setDetails(item.details);
        setGoogleWork(item.googleWorkUrl ?? '');
        setLectureMoment(item.lectureMoment);
        setSection(item.section ?? '');
        setGoalTarget(item.goal ? String(item.goal.target) : '');
        setGoalUnit(item.goal?.unit ?? '');
        setGoalDone(item.goal && item.goal.done > 0 ? String(item.goal.done) : '');
        setCreatedAt(item.createdAt);
        const kept = readPlannerDraft(form);
        if (kept) fillFrom(kept);
      }
      setLoaded(true);
    });
    return () => { active = false; };
  }, [id, isNew]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty.current) event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  useEffect(() => {
    if (problems.length > 0) problemsRef.current?.focus();
  }, [problems]);

  if (!loaded) return <p className="page muted">Loading…</p>;
  if (missing) return <div className="page"><h1>This item doesn't exist</h1><Link className="button" to="/planner">Go to Planner</Link></div>;

  const touch = <T,>(setter: (value: T) => void) => (value: T) => {
    dirty.current = true;
    setHasDraft(true);
    setter(value);
  };

  const cancelTo = setupFromCourse && courseId ? '/courses/' + encodeURIComponent(courseId) : '/planner';
  const protectDraft = (destination: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    if (saving || dirty.current) {
      event.preventDefault();
      if (!saving) setLeaveTo(destination);
    }
  };

  const save = async () => {
    const found: string[] = [];
    if (!title.trim()) found.push('Enter a name.');
    if (type === 'Assignment' && googleWork.trim() && !workLink) found.push('Use a normal Google Docs, Slides, or Sheets edit or view link.');
    if (dueDate && !isValidDate(dueDate)) found.push('Enter a real due date.');
    if (dueTime && !dueDate) found.push('Add a due date to go with the time.');
    const hours = estimate.trim() === '' ? null : Number(estimate);
    if (hours !== null && (!Number.isFinite(hours) || hours <= 0)) found.push('Enter estimated hours as a number above 0, or leave it empty.');
    const worth = points.trim() === '' ? null : Number(points);
    if (worth !== null && (!Number.isFinite(worth) || worth < 0)) found.push('Enter points as a number of 0 or more, or leave it empty.');
    const scored = earned.trim() === '' ? null : Number(earned);
    if (scored !== null && (!Number.isFinite(scored) || scored < 0)) found.push('Enter the marks you got as a number of 0 or more, or leave it empty.');
    const target = goalTarget.trim() === '' ? null : Number(goalTarget);
    if (target !== null && (!Number.isFinite(target) || target <= 0)) found.push('Enter a goal as a number above 0, or leave it empty.');
    const recorded = goalDone.trim() === '' ? null : Number(goalDone);
    if (recorded !== null && (!Number.isFinite(recorded) || recorded < 0)) found.push('Enter what you did as a number of 0 or more, or leave it empty.');
    if (recorded !== null && target === null) found.push('Add a goal to go with what you did.');
    setProblems(found);
    if (found.length > 0) return;
    setSaving(true);
    try {
      await savePlannerItem({
        id: isNew ? newId.current : id,
        title: title.trim(),
        courseId: courseId || null,
        type,
        dueDate,
        dueTime: dueDate ? dueTime : '',
        status,
        priority,
        estimateHours: hours,
        points: worth,
        earnedPoints: scored,
        categoryId: categoryId || null,
        details: details.trim(),
        ...(type === 'Assignment' ? { googleWorkUrl: workLink?.url ?? '' } : {}),
        ...(lectureMoment ? { lectureMoment } : {}),
        section: section.trim(),
        // A goal only exists once there's a target; without one this is an ordinary tick-box task.
        goal: target === null ? undefined : { target, unit: goalUnit.trim(), done: recorded ?? 0 },
        createdAt,
      });
      letGo();
      if (stillHere.current) {
        // Back where it was started, with a way to add more to it.
        if (setupFromCourse && courseId) navigate('/courses/' + encodeURIComponent(courseId), { replace: true, state: { savedWork: { id: newId.current, title: title.trim() } } });
        // Say it was saved, with the way back to its course, instead of landing silently on the Planner.
        else navigate('/planner', { replace: true, state: { saved: title.trim(), courseId: courseId || null } });
      }
    } catch (error) {
      setProblems([`This wasn't saved, but your text is still here. ${(error as Error).message}`]);
      setSaving(false);
    }
  };

  const editorActions = (
        <div className={importing ? "planner-editor-actions assignment-import-review-actions" : isNew ? "planner-editor-actions planner-editor-early-actions" : "planner-editor-actions"}>
          <p className="muted small planner-editor-draft" role="status">{saving ? 'Saving…' : hasDraft ? 'Unsaved changes' : ''}</p>
          <div className="session-actions">
            <button className="button primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save item'}</button>
            <Link className="button quiet" to={cancelTo} onClick={(event) => { if (saving) event.preventDefault(); else letGo(); }}>Cancel</Link>
          </div>
          {isNew && type === 'Assignment' && <p className="muted small page-lead">After saving, you can attach instructions or a rubric and add steps.</p>}
        </div>
  );

  return (
    <div className="page planner-form planner-editor">
      {linkedCourse && <p className="planner-editor-back"><Link className="button quiet back-link" to={`/courses/${encodeURIComponent(linkedCourse.id)}`} onClick={protectDraft(`/courses/${encodeURIComponent(linkedCourse.id)}`)}>Back to {linkedCourse.name}</Link></p>}
      <header className="planner-editor-head">
        <h1 ref={importHeading} tabIndex={-1}>{importing ? (reviewing ? 'Review assignment' : 'Import assignment') : isNew ? (setupFromCourse ? 'Add assignment' : 'Add item') : 'Edit item'}</h1>
      </header>
      {restored && hasDraft && <div className="notice planner-draft-back" role="status" data-testid="draft-back">
        <p>You left before saving, so what you typed is still here.</p>
        <button type="button" className="text-button" onClick={() => { letGo(); onStartOver(); }}>{isNew ? 'Start over' : 'Go back to the saved version'}</button>
      </div>}
      {otherDraft && !hasDraft && <p className="notice" data-testid="other-draft">You have an unfinished item{otherDraft.title && `, “${otherDraft.title}”`}. <Link to={otherDraft.to}>Finish it</Link></p>}
      {importing && !reviewing && <>
        <AssignmentImportDraft cancel={<Link className="button quiet" to={cancelTo} onClick={letGo}>Cancel</Link>} onPreview={(draft) => {
          dirty.current = true;
          setHasDraft(true);
          setTitle(draft.title);
          setDetails(assignmentDetails(draft));
          setDueDate(draft.dueDate);
          setImportDateNote(draft.dueDate ? 'Check the date against the source. No due time was assumed.' : 'No clear due date was filled in. Add or confirm it below.');
          setReviewing(true);
        }} />
      </>}
      {importing && reviewing && <p className="notice assignment-import-review" role="status">{importDateNote} Nothing is saved until you choose Save item.</p>}
      {(!importing || reviewing) && <form className="planner-editor-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        {isNew && !importing && editorActions}
        <section className="planner-editor-card" aria-labelledby="planner-editor-basics">
          <h2 id="planner-editor-basics">Basics</h2>
          {isNew && <p className="muted small">Only a name is required. {setupFromCourse && linkedCourse ? 'Add a due date if you know it.' : <>Choose a {words.course} or add a due date if you have one.</>}</p>}
          <label>Name<input aria-required="true" value={title} onChange={(event) => touch(setTitle)(event.target.value)} placeholder="Chapter 3 homework" /></label>
          <div className="form-row">
            <label>Type
              <select value={type} onChange={(event) => touch(setType)(event.target.value as PlannerType)}>
                {PLANNER_TYPES.map((option) => <option key={option}>{option}</option>)}
              </select>
            </label>
            <label>{words.Course}
              <select aria-label={words.Course} value={courseId} onChange={(event) => touch(setCourseId)(event.target.value)}>
                <option value="">No {words.course}</option>
                {courses?.map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
              </select>
            </label>
          </div>
          <div className="form-row">
            <label>Due date<input type="date" value={dueDate} onChange={(event) => touch(setDueDate)(event.target.value)} /></label>
            <label>Due time (optional)<input type="time" value={dueTime} onChange={(event) => touch(setDueTime)(event.target.value)} /></label>
          </div>
        </section>
        <MoreDetails folds={isNew && !importing} open={Boolean(restored || lectureMoment || problems.length)}>
        <section className="planner-editor-card" aria-labelledby="planner-editor-instructions">
          <h2 id="planner-editor-instructions">{type === 'Assignment' ? 'Instructions and links' : 'Notes and links'}</h2>
          <label>Details (optional)<textarea value={details} onChange={(event) => touch(setDetails)(event.target.value)} placeholder="Pages 40 to 52, odd problems only" /></label>
          {type === 'Assignment' && <div className="planner-group">
            <label>Google work link (optional)
              <input type="url" value={googleWork} onChange={(event) => touch(setGoogleWork)(event.target.value)}
                placeholder="https://docs.google.com/document/…" aria-describedby="google-work-help" />
            </label>
            <p id="google-work-help" className="muted small">Keep the working Google Doc, Slides, or Sheets file with this assignment. Opening the link doesn’t change its sharing permissions.</p>
            {workLink && <p><a href={workLink.url} target="_blank" rel="noopener noreferrer">Open linked {workLink.label}</a></p>}
          </div>}
          {lectureMoment && <p><Link to={`/files/${encodeURIComponent(lectureMoment.materialId)}?atMs=${lectureMoment.atMs}`}>
            Open recording at {formatStamp(lectureMoment.atMs)}
          </Link>{isNew && ' · Save this follow-up only when it is ready.'}</p>}
          {source && <p><a className="button" href={source} target="_blank" rel="noopener noreferrer">Open assignment source</a></p>}
        </section>
        <section className="planner-editor-card" aria-labelledby="planner-editor-optional">
          <h2 id="planner-editor-optional">Tracking and grades</h2>
          <div className="form-row">
            <label>Status
              <select value={status} onChange={(event) => touch(setStatus)(event.target.value as PlannerStatus)}>
                {PLANNER_STATUSES.map((option) => <option key={option}>{option}</option>)}
              </select>
            </label>
            <label>Priority
              <select value={priority} onChange={(event) => touch(setPriority)(event.target.value as PlannerPriority)}>
                {PLANNER_PRIORITIES.map((option) => <option key={option}>{option}</option>)}
              </select>
            </label>
            <label>Estimated hours (optional)<input inputMode="decimal" value={estimate} onChange={(event) => touch(setEstimate)(event.target.value)} /></label>
            <label>Points it is worth (optional)<input inputMode="decimal" value={points} onChange={(event) => touch(setPoints)(event.target.value)} /></label>
            <label>Marks you got (optional)<input inputMode="decimal" value={earned} onChange={(event) => touch(setEarned)(event.target.value)} /></label>
            {categories.length > 0 && (
              <label>Grading category
                <select value={categoryId} onChange={(event) => touch(setCategoryId)(event.target.value)}>
                  <option value="">Not in a category</option>
                  {categories.map((category) => <option key={category.id} value={category.id}>{category.weight ? `${category.name} (${category.weight}%)` : category.name}</option>)}
                </select>
              </label>
            )}
          </div>
          <label>Section (optional)
            <input
              value={section}
              list="planner-sections"
              placeholder="Morning routine"
              onChange={(event) => touch(setSection)(event.target.value)}
            />
          </label>
          <datalist id="planner-sections">{sectionNames.map((name) => <option key={name} value={name} />)}</datalist>
          <fieldset className="goal-fields">
            <legend>A goal you can measure (optional)</legend>
            <p className="muted small">Set a target you can measure, like reading 20 pages or studying for 30 minutes. Reaching the target counts as done. Going past it is fine.</p>
            <div className="field-row">
              <label>Goal<input inputMode="decimal" value={goalTarget} placeholder="15" onChange={(event) => touch(setGoalTarget)(event.target.value)} /></label>
              <label>In what<input value={goalUnit} placeholder="minutes" onChange={(event) => touch(setGoalUnit)(event.target.value)} /></label>
              <label>What you did so far<input inputMode="decimal" value={goalDone} onChange={(event) => touch(setGoalDone)(event.target.value)} /></label>
            </div>
          </fieldset>
        </section>
        </MoreDetails>
        {!isNew && type === 'Assignment' && <AssignmentSourceReview key={'source-review-' + id} source={source} details={details} dueDate={dueDate} onUseDate={touch(setDueDate)} />}
        {problems.length > 0 && (
          <div className="error-box" role="alert" tabIndex={-1} ref={problemsRef} data-testid="planner-problems">
            <strong>This isn't saved yet.</strong>
            <ul>{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
          </div>
        )}
        {(!isNew || importing) && editorActions}
      </form>}
      {!isNew && <section className="planner-editor-resources" aria-labelledby="planner-editor-resources">
        <h2 id="planner-editor-resources">{type === 'Assignment' ? 'Assignment files and steps' : 'Files and steps'}</h2>
        {type === 'Assignment' && <AssignmentDirectionsFiles key={'directions-' + id} itemId={id} />}
        <AssignmentRubrics key={'rubrics-' + id} itemId={id} />
        <AssignmentSteps itemId={id} />
        <LinkedFiles itemId={id} />
      </section>}
      {!isNew && <div className="planner-editor-tools">
        <Link className="button" to={`/calendar/event/new?plannerItem=${id}&title=${encodeURIComponent(title)}&course=${courseId}`}
          onClick={protectDraft(`/calendar/event/new?plannerItem=${id}&title=${encodeURIComponent(title)}&course=${courseId}`)}>Schedule time for this</Link>
        <button type="button" className="text-button danger-text" onClick={() => setConfirmDelete(true)} disabled={saving}>Delete item</button>
      </div>}
      {leaveTo && <ConfirmDialog
        title="Discard unsaved changes?"
        confirmLabel="Discard changes"
        onCancel={() => setLeaveTo(null)}
        onConfirm={() => {
          letGo();
          const destination = leaveTo;
          setLeaveTo(null);
          navigate(destination);
        }}
      ><p>Changes to this item won't be saved. Files and steps you already saved stay attached.</p></ConfirmDialog>}
      {confirmDelete && (
        <ConfirmDialog
          title={`Delete ${title || 'this item'}?`}
          confirmLabel="Delete item"
          onCancel={() => setConfirmDelete(false)}
          onConfirm={async () => {
            setConfirmDelete(false);
            try {
              await deletePlannerItem(id);
              letGo();
              if (stillHere.current) navigate('/planner', { replace: true });
            } catch (error) {
              setProblems([`It wasn't deleted. ${(error as Error).message}`]);
            }
          }}
        >
          <p>It goes to Trash, where you can restore it.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

const MORE_KEY = 'study-forge-more-details';
/** A new item asks for a name, course and date. The rest waits here, and stays open for a student who uses it. */
function MoreDetails({ folds, open, children }: { folds: boolean; open: boolean; children: ReactNode }) {
  const [wanted] = useState(() => { try { return localStorage.getItem(MORE_KEY) === 'open'; } catch { return false; } });
  if (!folds) return <>{children}</>;
  return <details className="planner-more" open={open || wanted} onToggle={(event) => {
    try { localStorage.setItem(MORE_KEY, event.currentTarget.open ? 'open' : 'closed'); } catch { /* It opens folded next time. */ }
  }}>
    <summary>More details</summary>
    <p className="muted small">Instructions, time estimate, points, priority and goals. All optional.</p>
    {children}
  </details>;
}
