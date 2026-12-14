import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import './StudyPlanPage.css';
import { DirectionsLink } from '../components/DirectionsLink';
import { CalendarViewLinks } from '../components/WorkspaceViewLinks';
import { listCalendarEvents, removeCalendarEvents, saveCalendarEvents } from '../data/calendar';
import { addDays, describeTime, formatTime } from '../data/calendarRules';
import { formatDay } from '../data/dateFormat';
import { classesOnDate, isSchoolDay } from '../data/dayClasses';
import { getActiveAccount } from '../data/account';
import { saveCampus, useCampus } from '../data/campusDirections';
import { listPlannerItems } from '../data/planner';
import { isDone, localNow } from '../data/plannerRules';
import { useSchool, useSchoolWords } from '../data/schoolLevel';
import { listSpecialDays } from '../data/specialDays';
import { listCourses } from '../data/store';
import { buildStudyPlan, cleanStudyTimes, DAILY_CHOICES, LEISURE_CHOICES, MEAL_CHOICES, PLAN_DAYS, REST_CHOICES, SESSION_CHOICES, travelMinutes, type PlanSession, type StudyTimes } from '../data/studyPlanRules';
import { formatDuration } from '../data/studyTimeRules';
import { getTimetable } from '../data/timetable';
import { useLive } from '../data/useLive';

// Kept per account and school level, so a new level starts from hours that suit it.
const who = () => getActiveAccount()?.uid ?? 'guest';
const timesKey = (level: string) => `study-forge-study-times:${who()}:${level}`;
const skippedKey = () => `study-forge-plan-skipped:${who()}`;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const read = (key: string): unknown => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } };
const keep = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* It lasts until the page closes. */ } };
const lengthWords = (minutes: number) => formatDuration(minutes * 60);

type Row = { key: string; title: string; label: string; startTime: string; endTime: string; to: string; place?: string; session?: PlanSession };

export function StudyPlanPage() {
  const school = useSchool();
  const { level } = school;
  const words = useSchoolWords();
  const [today] = useState(localNow);
  const [week, setWeek] = useState(0);
  const [chosen, setChosen] = useState<{ level: string; times: StudyTimes } | null>(null);
  const saved = useMemo(() => cleanStudyTimes(read(timesKey(level)), level), [level]);
  const times = chosen?.level === level ? chosen.times : saved;
  const [skipped, setSkipped] = useState<string[]>(() => {
    const saved = read(skippedKey());
    return Array.isArray(saved) ? saved.filter((entry): entry is string => typeof entry === 'string' && entry.slice(-10) >= today.date) : [];
  });
  const [added, setAdded] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const { data, error } = useLive(async () => {
    const [events, items, courses, timetable, specialDays] = await Promise.all([listCalendarEvents(), listPlannerItems(), listCourses(), getTimetable(), listSpecialDays()]);
    return { events: events.filter((event) => !event.hidden), items, courses, timetable, specialDays };
  });
  const days = useMemo(() => Array.from({ length: PLAN_DAYS }, (_, index) => addDays(today.date, index)), [today.date]);
  const made = useMemo(() => {
    if (!data) return null;
    const classes = new Map(days.map((day) => [day, classesOnDate(day, { ...data, school })]));
    const others = data.events.filter((event) => event.kind !== 'Class' && event.kind !== 'No classes');
    const plan = buildStudyPlan({
      items: data.items, times, now: today, skipped, level,
      schoolDays: days.filter((date) => isSchoolDay(date, { ...data, school })),
      busy: [...days.flatMap((date) => (classes.get(date) ?? []).map((entry) => ({ ...entry, date, rest: true, travel: travelMinutes({ ...entry, kind: 'Class' }, level) }))),
        ...others.filter((event) => !event.completed).map((event) => ({ ...event, travel: travelMinutes(event, level) }))],
      reserved: data.events.filter((event) => event.kind === 'Study block' && (event.completed || event.date >= today.date)),
    });
    const rows = new Map(days.map((date) => [date, [
      ...(classes.get(date) ?? []).map((entry): Row => ({ key: entry.key, title: entry.title, label: 'Class', startTime: entry.startTime, endTime: entry.endTime, to: entry.to, place: entry.location })),
      ...others.filter((event) => event.date === date && !event.completed).map((event): Row => ({ key: event.id, title: event.title, label: event.kind, startTime: event.startTime, endTime: event.endTime, to: `/calendar/event/${encodeURIComponent(event.id)}`, place: event.location })),
      ...plan.sessions.filter((session) => session.date === date).map((session): Row => ({ key: session.key, title: session.title, label: 'Suggested', startTime: session.startTime, endTime: session.endTime, to: `/planner/${encodeURIComponent(session.itemId)}`, session })),
      ...data.items.filter((item) => item.dueDate === date && !item.hiddenFromList && !isDone(item)).map((item): Row => ({ key: `due-${item.id}`, title: item.title, label: 'Due', startTime: item.dueTime, endTime: '', to: `/planner/${encodeURIComponent(item.id)}` })),
    ].sort((a, b) => (a.startTime || (a.label === 'Due' ? '99' : '')).localeCompare(b.startTime || (b.label === 'Due' ? '99' : '')) || a.title.localeCompare(b.title))]));
    return { plan, rows };
  }, [data, days, school, skipped, times, today, level]);

  const change = (next: Partial<StudyTimes>) => {
    const value = { ...times, ...next };
    if (value.from >= value.to || (value.schoolFrom && value.schoolFrom >= value.schoolTo)) return;
    setChosen({ level, times: value });
    keep(timesKey(level), value);
  };
  const skip = (session: PlanSession) => {
    const next = [...skipped, `${session.itemId}|${session.date}`];
    setSkipped(next);
    keep(skippedKey(), next);
  };
  const save = async (sessions: PlanSession[]) => {
    setBusy(true);
    setFailure('');
    try {
      const blocks = sessions.map((session) => ({
        id: crypto.randomUUID(), title: session.title, courseId: session.courseId, kind: 'Study block' as const, date: session.date, startTime: session.startTime, endTime: session.endTime,
        location: '', whatToDo: '', priority: 'Normal' as const, completed: false, seriesId: '', plannerItemId: session.itemId, source: 'manual' as const, sourceCalendar: '', hidden: false,
      }));
      await saveCalendarEvents(blocks);
      setAdded(blocks.map((block) => block.id));
    } catch (problem) {
      setFailure(`The plan wasn't added. ${(problem as Error).message}`);
    } finally { setBusy(false); }
  };

  const shown = days.slice(week * 7, week * 7 + 7);
  const sessions = made?.plan.sessions.filter((session) => shown.includes(session.date)) ?? [];
  const minutes = sessions.reduce((sum, session) => sum + session.minutes, 0);
  const guessed = new Set(made?.plan.guessed ?? []);
  const usesGuess = sessions.some((session) => guessed.has(session.itemId));
  const hasWork = Boolean(data?.items.some((item) => !isDone(item) && !item.hiddenFromList && item.dueDate && item.dueDate <= days[days.length - 1]));

  return (
    <div className="page study-plan">
      <header className="workspace-page-head study-plan-controls">
        <div><span className="workspace-eyebrow">Calendar</span><h1>Study plan</h1>
          <p className="muted">Study Forge makes this for you. It finds the free time around your classes and events, then fits in study time for what’s due, and still leaves you time to eat, rest and see people.</p></div>
      </header>
      <div className="study-plan-controls"><CalendarViewLinks active="study-plan" /></div>
      {error && <p role="alert" className="error">Your study plan couldn’t be made. {error.message}</p>}
      {!error && !made && <p className="muted">Making your plan…</p>}
      {made && <>
        <section className="dash-card study-plan-summary study-plan-controls" aria-label="Your plan">
          <p data-testid="study-plan-summary"><strong>{sessions.length
            ? `${sessions.length} study ${sessions.length === 1 ? 'session' : 'sessions'}, ${lengthWords(minutes)} in all`
            : !hasWork ? 'Nothing is due in the next two weeks' : 'No study sessions to suggest for these days'}</strong></p>
          {!hasWork && <p className="muted">Add an assignment or exam with a due date, and your plan fills itself in.</p>}
          {usesGuess && <p className="muted small">Some work has no time estimate, so a usual length was used. Add your own estimate to an item to make this fit you better.</p>}
          {made.plan.short.length > 0 && <div className="notice" data-testid="study-plan-short">
            <p>There isn’t enough free time before these are due:</p>
            <ul>{made.plan.short.map(({ item, minutes: missing }) => <li key={item.id}><Link to={`/planner/${encodeURIComponent(item.id)}`}>{item.title}</Link>: {lengthWords(missing)} short</li>)}</ul>
            <p>Allow more study time below, or start these sooner.</p>
          </div>}
          {failure && <p className="error" role="alert">{failure}</p>}
          {added.length > 0 && <p className="notice" role="status">Added {added.length} study {added.length === 1 ? 'block' : 'blocks'} to your Study Forge calendar.{' '}
            <button className="text-button inline-action" type="button" onClick={() => { const ids = added; setAdded([]); removeCalendarEvents(ids).catch((problem: Error) => setFailure(problem.message)); }}>Undo</button></p>}
          <div className="session-actions">
            {sessions.length > 0 && <button className="button primary" type="button" disabled={busy} onClick={() => void save(sessions)}>{busy ? 'Adding…' : 'Add this plan to my calendar'}</button>}
            {!hasWork && <Link className="button primary" to="/planner/new">Add work</Link>}
            <button className="button" type="button" onClick={() => window.print()}>Print</button>
          </div>
        </section>

        <details className="study-plan-settings study-plan-controls">
          <summary>When I can study</summary>
          <p className="study-plan-ask">Days to study</p>
          <div className="day-picks" role="group" aria-label="Days to study">
            {WEEKDAYS.map((name, day) => <label key={name} className="day-pick"><input type="checkbox" checked={times.days.includes(day)}
              onChange={(event) => change({ days: event.target.checked ? [...times.days, day].sort() : times.days.filter((entry) => entry !== day) })} />{name}</label>)}
          </div>
          <div className="form-row">
            <label>Not before<input type="time" value={times.from} max={times.to} onChange={(event) => { if (event.target.value) change({ from: event.target.value }); }} /></label>
            <label>Not after<input type="time" value={times.to} min={times.from} onChange={(event) => { if (event.target.value) change({ to: event.target.value }); }} /></label>
            <label>Each session<select value={times.session} onChange={(event) => change({ session: Number(event.target.value) })}>{SESSION_CHOICES.map((value) => <option key={value} value={value}>{value} minutes</option>)}</select></label>
            <label>Most in a day<select value={times.most} onChange={(event) => change({ most: Number(event.target.value) })}>{DAILY_CHOICES.map((value) => <option key={value} value={value}>{lengthWords(value)}</option>)}</select></label>
          </div>
          <div className="form-row">
            {level !== 'college' && <>
              <label>School starts<input type="time" value={times.schoolFrom} onChange={(event) => { if (event.target.value) change({ schoolFrom: event.target.value }); }} /></label>
              <label>School ends<input type="time" value={times.schoolTo} onChange={(event) => { if (event.target.value) change({ schoolTo: event.target.value }); }} /></label>
            </>}
            <label>{level === 'college' ? 'Free time after class' : 'Free time after school'}<select value={times.rest} onChange={(event) => change({ rest: Number(event.target.value) })}>{REST_CHOICES.map((value) => <option key={value} value={value}>{value ? lengthWords(value) : 'None'}</option>)}</select></label>
            <label>Free time every day<select value={times.leisure} onChange={(event) => change({ leisure: Number(event.target.value) })}>{LEISURE_CHOICES.map((value) => <option key={value} value={value}>{value ? lengthWords(value) : 'None'}</option>)}</select></label>
            <label>Lunch<select value={times.lunch} onChange={(event) => change({ lunch: Number(event.target.value) })}>{MEAL_CHOICES.map((value) => <option key={value} value={value}>{value ? lengthWords(value) : 'Don’t keep time'}</option>)}</select></label>
            <label>Dinner<select value={times.dinner} onChange={(event) => change({ dinner: Number(event.target.value) })}>{MEAL_CHOICES.map((value) => <option key={value} value={value}>{value ? lengthWords(value) : 'Don’t keep time'}</option>)}</select></label>
          </div>
          <p className="muted small">Sundays get half as much study. {level === 'college' ? 'Lunch and dinner move to fit around your classes, and walking time is already counted.' : `On school days, lunch is at school. Nothing is planned until you’re out of ${words.courses === 'classes' ? 'class' : 'school'} and have had a break.`}</p>
          <p className="study-plan-ask">Evenings to keep free, for friends, family or just resting</p>
          <div className="day-picks" role="group" aria-label="Evenings to keep free">
            {WEEKDAYS.map((name, day) => <label key={name} className="day-pick"><input type="checkbox" aria-label={`${name} evening`} checked={times.evenings.includes(day)}
              onChange={(event) => change({ evenings: event.target.checked ? [...times.evenings, day].sort() : times.evenings.filter((entry) => entry !== day) })} />{name}</label>)}
          </div>
          {skipped.length > 0 && <p><button className="text-button" type="button" onClick={() => { setSkipped([]); keep(skippedKey(), []); }}>Bring back sessions I took out</button></p>}
        </details>
        {level === 'college' && <CampusHelp />}
        <OwnBlock first={today.date} onFailure={setFailure} />

        <div className="study-plan-weeks study-plan-controls" role="group" aria-label="Which week">
          <button className="button" type="button" aria-pressed={week === 0} onClick={() => setWeek(0)}>Next 7 days</button>
          <button className="button" type="button" aria-pressed={week === 1} onClick={() => setWeek(1)}>The week after</button>
        </div>
        <section className="study-plan-sheet" aria-label="Your study plan, day by day">
          <h2>{formatDay(shown[0], { month: 'long', day: 'numeric' })} to {formatDay(shown[6], { month: 'long', day: 'numeric' })}</h2>
          <div className="study-plan-days">
            {shown.map((day) => {
              const rows = made.rows.get(day) ?? [];
              return <section key={day} className="study-plan-day" data-date={day}>
                <h3>{day === today.date ? 'Today' : formatDay(day, { weekday: 'long' })} <span className="muted small">{formatDay(day, { month: 'short', day: 'numeric' })}</span></h3>
                {rows.length ? <ul>{rows.map((row) => <li key={row.key} data-kind={row.label}>
                  <span className="study-plan-time">{row.label === 'Due' ? row.startTime ? `Due ${formatTime(row.startTime)}` : 'Due' : describeTime(row)}</span>
                  <Link to={row.to}>{row.title}</Link>
                  <span className="study-plan-kind">{[row.label === 'Suggested' ? 'Study time' : row.label === 'Due' ? '' : row.label, row.place].filter(Boolean).join(' · ')}</span>
                  {row.place && <DirectionsLink place={row.place} title={row.title} />}
                  {row.session && <button type="button" className="text-button study-plan-controls" aria-label={`Take out ${row.title}, ${describeTime(row)}`} onClick={() => skip(row.session!)}>Take out</button>}
                </li>)}</ul> : <p className="muted small">Nothing planned.</p>}
              </section>;
            })}
          </div>
        </section>
      </>}
    </div>
  );
}

/** For a student who's new to campus. Off until asked for, and a tap on a link opens Google Maps. */
function CampusHelp() {
  const campus = useCampus();
  const words = useSchoolWords();
  const { collegeLabel } = useSchool();
  return (
    <details className="study-plan-settings study-plan-controls">
      <summary>New to campus?</summary>
      <label className="check"><input type="checkbox" checked={campus.on} onChange={(event) => saveCampus({ ...campus, on: event.target.checked })} />
        <span>Show directions to my {words.courses === 'classes' ? 'classes' : 'class buildings'}</span></label>
      {campus.on && <>
        <label>Your {collegeLabel}<input value={campus.school} maxLength={120} autoComplete="organization" onChange={(event) => saveCampus({ ...campus, school: event.target.value })} /></label>
        <p className="muted small">A Directions link now shows beside each class that has a place. It opens Google Maps with the walk from where you are. Google only sees the building and your {collegeLabel} when you tap it.</p>
      </>}
    </details>
  );
}

/** A study block the student picks themselves. The plan then works around it. */
function OwnBlock({ first, onFailure }: { first: string; onFailure: (message: string) => void }) {
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(first);
  const [begin, setBegin] = useState('');
  const [end, setEnd] = useState('');
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setDone('');
    if (!title.trim() || !date || !begin || !end || end <= begin) { setProblem('Enter a name, a day, and an end time after the start time.'); return; }
    setProblem('');
    onFailure('');
    try {
      await saveCalendarEvents([{ id: crypto.randomUUID(), title: title.trim().slice(0, 180), courseId: null, kind: 'Study block', date, startTime: begin, endTime: end, location: '', whatToDo: '', priority: 'Normal', completed: false, seriesId: '', plannerItemId: null, source: 'manual', sourceCalendar: '', hidden: false }]);
      setDone(`Added ${title.trim()} to your calendar.`);
      setTitle('');
    } catch (failure) { setProblem(`That wasn't added. ${(failure as Error).message}`); }
  };
  return (
    <details className="study-plan-settings study-plan-controls">
      <summary>Add my own study time</summary>
      <form className="study-plan-own" onSubmit={(event) => void submit(event)}>
        <label>What to study<input value={title} maxLength={180} onChange={(event) => setTitle(event.target.value)} /></label>
        <div className="form-row">
          <label>Day<input type="date" min={first} value={date} onChange={(event) => setDate(event.target.value)} /></label>
          <label>Starts<input type="time" value={begin} onChange={(event) => setBegin(event.target.value)} /></label>
          <label>Ends<input type="time" value={end} onChange={(event) => setEnd(event.target.value)} /></label>
        </div>
        {problem && <p role="alert" className="error">{problem}</p>}
        {done && <p role="status" className="muted">{done}</p>}
        <button className="button" type="submit">Add study time</button>
      </form>
    </details>
  );
}
