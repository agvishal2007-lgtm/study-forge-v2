import './PlannerPage.css';
import { useSchool, useSchoolWords } from '../data/schoolLevel';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { PlannerList } from '../components/PlannerList';
import { listPlannerItems } from '../data/planner';
import { GROUP_LABEL, groupBySection, groupItems, isDone, localNow } from '../data/plannerRules';
import { setDisplayPref, useDisplayPrefs } from '../data/displayPrefs';
import { listAllCourses } from '../data/store';
import { listAllGradeCategories } from '../data/grades';
import { matchesCourseScope, scopedPath } from '../data/courseScope';
import { useLive } from '../data/useLive';
import { SyllabusImport } from './SyllabusImport';
import { PriorityView } from './PriorityView';
import { PRIORITY_MODES, PRIORITY_MODE_LABEL, type PriorityMode } from '../data/priorityRules';
import { savedMode, saveMode, savedPinned, savePinned, savedWeights, saveWeights } from '../data/priorityChoice';

export function PlannerPage() {
  const words = useSchoolWords();
  const school = useSchool();
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Wider than a phone, the filters are always showing; only a phone folds them away.
  const [wide, setWide] = useState(() => typeof window === 'undefined' || !window.matchMedia('(max-width: 640px)').matches);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 640px)');
    const update = () => setWide(!query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const justSaved = (useLocation().state ?? null) as { saved?: string; courseId?: string | null } | null;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const courseId = params.get('course') ?? '';
  const requestedShow = params.get('show');
  const requestedKind = params.get('kind');
  const kind = requestedKind === 'course' || requestedKind === 'personal' ? requestedKind : 'all';
  // The URL remembers the view only. Changing it does not touch any Planner records.
  const changeFilters = (values: Record<'course' | 'show' | 'kind', string> | Partial<Record<'course' | 'show' | 'kind', string>>) => {
    setParams(current => {
      // Start from the address as it is right now. Two quick choices in a row (a course, then
      // To do) otherwise built the second from a copy made before the first, and lost it.
      const now = window.location.hash.split('?')[1];
      const updated = new URLSearchParams(window.location.hash.startsWith('#/') ? now ?? '' : current);
      Object.entries(values).forEach(([key, value]) => {
        if (value && value !== 'all') updated.set(key, value); else updated.delete(key);
      });
      return updated;
    }, { replace: true });
  };
  const { completed, grouping } = useDisplayPrefs();
  const toolsLow = useRef<boolean>(undefined);
  const [mode, setMode] = useState<PriorityMode>(savedMode);
  const [weights, setWeights] = useState(savedWeights);
  const [pinned, setPinned] = useState(savedPinned);
  const { data, error } = useLive(async () => {
    const [items, courses, categories] = await Promise.all([listPlannerItems(), listAllCourses(), listAllGradeCategories()]);
    return { items, courses, categories };
  });
  const hiddenCount = data?.items.filter((item) => item.hiddenFromList).length;
  const show = requestedShow === 'todo' || requestedShow === 'done' || (requestedShow === 'hidden' && hiddenCount !== 0) ? requestedShow : 'all';
  // If the last hidden item is restored, return to the normal list without clearing other filters.
  useEffect(() => {
    if (requestedShow !== 'hidden' || hiddenCount !== 0) return;
    setParams(current => {
      const updated = new URLSearchParams(current);
      if (updated.get('show') === 'hidden') updated.delete('show');
      return updated;
    }, { replace: true });
  }, [requestedShow, hiddenCount, setParams]);
  if (error) return <div className="page"><h1>Planner</h1><p className="error" role="alert">Your planner couldn't be loaded. {error.message}</p></div>;
  if (!data) return <p className="page muted">Loading…</p>;
  const doneCount = data.items.filter(isDone).length;
  const shown = data.items.filter((item) => {
    // Anything taken off the list is out of every view but the one for finding it again.
    if (Boolean(item.hiddenFromList) !== (show === 'hidden')) return false;
    if (!matchesCourseScope(item.courseId, courseId)) return false;
    if (kind === 'course' && !item.courseId) return false;
    if (kind === 'personal' && item.courseId) return false;
    const finished = isDone(item);
    if (show === 'done') return finished;
    if (show === 'todo') return !finished;
    // Everything: a finished task still shows unless the student asked for it to step aside, and
    // even then it's only out of this view — it's never changed and it's always in Done.
    return !finished || completed !== 'hidden';
  });
  const hasScope = Boolean(courseId) || kind !== 'all';
  // While any filter is in use, the filters stay showing so the student can see and clear it.
  const filtering = Boolean(courseId) || kind !== 'all' || show !== 'all';
  const emptyMessage = hasScope ? 'No items match these filters.'
    : show === 'done' ? 'Nothing is ticked off yet.'
    : show === 'todo' ? 'Nothing left to do here.'
    : show === 'hidden' ? 'No items have been taken off your list.'
    : 'No items are visible in this view.';
  const groups = groupItems(shown, localNow());
  const sections = groupBySection(shown);
  const bySection = grouping === 'section';
  // With work already saved, the list comes first and the ways to bring in more sit under it.
  // Decided once, so saving from a syllabus does not move (and reset) the box being used.
  toolsLow.current ??= data.items.length > 0 && params.get('syllabus') !== '1';
  const importTools = (
    <>
        <nav className="workspace-tools planner-import-tools" aria-label="Planner tools">
          <Link className="button planner-import-link" aria-describedby="planner-import-hint" to={scopedPath('/planner/new?import=1', courseId === 'none' ? '' : courseId)}>Import assignment</Link>
          <Link className="button" to="/planner/rubric-review">Check my writing</Link>
          <p id="planner-import-hint" className="muted small">Import: start with a link or paste the instructions.</p>
        </nav>
        {/* Syllabi come with high school and college classes, not elementary or middle school. */}
        {(school.level === 'high' || school.level === 'college') && <SyllabusImport courses={data.courses} items={data.items} initialCourse={courseId} initiallyOpen={params.get('syllabus') === '1'} />}
    </>
  );
  return (
    <div className="page planner-page">
      <header className="workspace-page-head">
        <div><span className="workspace-eyebrow">Plan</span><h1>Planner</h1>
          <p className="muted">Keep assignments, exams, and deadlines together.</p></div>
        <span data-tour="add-planner">
          <button className="button primary" onClick={() => navigate(scopedPath('/planner/new', courseId === 'none' ? '' : courseId))}>Add item</button>
        </span>
      </header>
      {justSaved?.saved && <p className="notice planner-saved" role="status" data-testid="planner-saved">
        Saved “{justSaved.saved}”.{justSaved.courseId && data.courses.some(course => course.id === justSaved.courseId) && <> <Link to={`/courses/${encodeURIComponent(justSaved.courseId)}`}>Back to {data.courses.find(course => course.id === justSaved.courseId)!.name}</Link></>}
      </p>}
      {!toolsLow.current && importTools}
      {/* On a phone, five dropdowns filled the screen before any work showed, so they fold away
          until wanted. They stay open on wider screens, and whenever a filter is in use. */}
      {data.items.length > 0 && <div className="planner-filters">
      {/* A plain button, not a details box: React decides when the filters show, so a choice
          being made can never be folded away underneath the student. */}
      {!wide && !filtering && <button type="button" className="button planner-filters-toggle" aria-expanded={filtersOpen}
        aria-controls="planner-filter-fields" onClick={() => setFiltersOpen(open => !open)}>Filter and sort</button>}
      {(wide || filtersOpen || filtering) && <fieldset className="workspace-filters" id="planner-filter-fields">
        <legend>Filter and sort</legend>
      {data.items.length > 0 && (
        <label className="search">Show
          <select value={show} aria-label="Show" onChange={event => changeFilters({ show: event.target.value })} data-testid="show-filter">
            <option value="all">Everything</option>
            <option value="todo">Still to do</option>
            <option value="done">Done{doneCount > 0 ? '' : ' (nothing yet)'}</option>
            {!!hiddenCount && <option value="hidden">Taken off my list ({hiddenCount})</option>}
          </select>
        </label>
      )}
      {data.items.length > 0 && (
        <label className="search">Kind
          <select value={kind} aria-label="Kind" onChange={event => changeFilters({ kind: event.target.value })} data-testid="kind-filter">
            <option value="all">{words.Course} work and personal</option>
            <option value="course">{words.Course} work</option>
            <option value="personal">Personal</option>
          </select>
        </label>
      )}
      {data.items.length > 0 && (
        <label className="search">{words.Course}
          <select value={courseId} aria-label={words.Course} onChange={event => changeFilters({ course: event.target.value })}>
            <option value="">All {words.courses}</option>
            {data.courses.filter((course) => course.status !== 'trashed').map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
            <option value="none">No {words.course}</option>
          </select>
        </label>
      )}
      {data.items.length > 0 && (
        <label className="search">Order by
          <select
            value={mode}
            aria-label="Order by"
            data-testid="priority-mode"
            onChange={(event) => {
              const chosen = event.target.value as PriorityMode;
              setMode(chosen);
              saveMode(chosen);
            }}
          >
            {PRIORITY_MODES.map((option) => <option key={option} value={option}>{PRIORITY_MODE_LABEL[option]}</option>)}
          </select>
        </label>
      )}
      {data.items.length > 0 && mode === 'due' && (
        <label className="search">Group by
          <select
            value={grouping}
            aria-label="Group by"
            data-testid="grouping"
            onChange={(event) => setDisplayPref('grouping', event.target.value as typeof grouping)}
          >
            <option value="due">When it's due</option>
            <option value="section">My own sections</option>
          </select>
        </label>
      )}
      {(courseId || kind !== 'all' || show !== 'all') && <div className="planner-filter-status">
        <span className="muted small" role="status">{shown.length} {shown.length === 1 ? 'item' : 'items'} shown</span>
        <button type="button" className="text-button" onClick={() => changeFilters({ course: '', show: 'all', kind: 'all' })}>Clear filters</button>
      </div>}
      </fieldset>}
      </div>}
      {data.items.length === 0 && <p className="muted planner-empty">Add an assignment, exam, or other deadline to get started. Once you have items, you can change how they’re ordered. Start from a <Link to="/courses">{words.course}</Link> if you would rather.</p>}
      {data.items.length > 0 && shown.length === 0 && (
        <p className="muted planner-empty" data-testid="planner-none">
          {emptyMessage}
        </p>
      )}
      {show === 'all' && completed === 'hidden' && doneCount > 0 && (
        <p className="muted small" data-testid="hidden-note">
          {doneCount === 1 ? '1 finished task is' : `${doneCount} finished tasks are`} set aside.{' '}
          <button className="text-button" type="button" onClick={() => changeFilters({ show: 'done' })}>See what's done</button>
        </p>
      )}
      {mode === 'due' && bySection
        ? sections.map(({ section, items }) => (
          <section key={section || 'no-section'} className="planner-group" aria-labelledby={`section-${section || 'none'}`} data-section={section || 'none'}>
            <h2 id={`section-${section || 'none'}`}>
              {section || 'No section'}
              <span className="muted planner-count"> ({items.length})</span>
            </h2>
            <PlannerList items={items} courses={data.courses} />
          </section>
        ))
        : mode === 'due'
        ? groups.map(({ group, items }) => (
          <section key={group} className="planner-group" aria-labelledby={`group-${group}`} data-group={group}>
            <h2 id={`group-${group}`} className={group === 'overdue' ? 'error' : undefined}>
              {GROUP_LABEL[group]}
              {group !== 'done' && <span className="muted planner-count"> ({items.length})</span>}
            </h2>
            <PlannerList items={items} courses={data.courses} />
          </section>
        ))
        : shown.length > 0 && (
          <PriorityView
            items={shown}
            courses={data.courses}
            categories={data.categories}
            today={localNow().date}
            mode={mode}
            weights={weights}
            pinned={pinned}
            onPin={(id) => {
              const next = pinned.includes(id) ? pinned.filter((other) => other !== id) : [...pinned, id];
              setPinned(next);
              savePinned(next);
            }}
            onWeights={(next) => { setWeights(next); saveWeights(next); }}
          />
        )}
      {toolsLow.current && importTools}
    </div>
  );
}
