import { scopedPath } from '../data/courseScope';
import { formatWhen } from '../data/dateFormat';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { PROVIDER_ACTION } from '../data/eventDetails';
import { Link, useSearchParams } from 'react-router-dom';
import { allowsAccounts, useSchool, useSchoolWords } from '../data/schoolLevel';
import { listCalendarEvents, getGoogleConnection, setEventCompleted } from '../data/calendar';
import { STATUS_LABEL, STATUS_MARK, workStatus, type WorkStatus } from '../data/statusRules';
import { classOverlaps, compareEvents, describeTime, minutesOf, monthGrid, monthOf, noClassesOn, shiftMonth, todaysPlan, visibleEvents } from '../data/calendarRules';
import { getActiveAccount } from '../data/account';
import { CalendarError, hasGoogleAccess, prepareGoogle } from '../data/googleCalendar';
import { getLatestFromGoogle, reportWords } from '../data/googleConnect';
import { listPlannerItems } from '../data/planner';
import { describeDue, isDone, isValidDate, localNow } from '../data/plannerRules';
import { listAllCourses } from '../data/store';
import type { CalendarEvent, Course, PlannerItem } from '../data/types';
import { useLive } from '../data/useLive';
import { CALENDAR_VIEWS, CalendarViewLinks } from '../components/WorkspaceViewLinks';

type View = (typeof CALENDAR_VIEWS)[number]['key'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHOWN_IN_CELL = 3;
const AUTO_UPDATE_MS = 15 * 60 * 1000;

const words = (date: string, options: Intl.DateTimeFormatOptions) => {
  const [year, month, day] = date.split('-').map(Number);
  return formatWhen(new Date(Date.UTC(year, month - 1, day)), { ...options, timeZone: 'UTC' });
};

function Completed({ event, onProblem }: { event: CalendarEvent; onProblem: (text: string) => void }) {
  return (
    <input
      type="checkbox"
      className="plan-check"
      aria-label={`${event.title} completed`}
      checked={event.completed}
      onChange={(change) => {
        setEventCompleted(event.id, change.target.checked).catch((error: Error) => onProblem(`That wasn't saved. ${error.message}`));
      }}
    />
  );
}

function TodayView({ events, deadlines, courses, today }: { events: CalendarEvent[]; deadlines: PlannerItem[]; courses: Course[]; today: string }) {
  const words = useSchoolWords();
  const [problem, setProblem] = useState('');
  const [showFinished, setShowFinished] = useState(false);
  const now = localNow();
  // A class isn't homework: it leaves the plan by itself when it ends, with nothing to tick.
  const ended = (event: CalendarEvent) => event.kind === 'Class' && !!event.endTime && event.endTime <= now.time;
  const plan = todaysPlan(events, today).filter((event) => !ended(event));
  const overlaps = classOverlaps(events.filter((event) => event.date === today));
  const noClasses = noClassesOn(events, today);
  const finished = visibleEvents(events).filter((event) => event.date === today && (event.completed || ended(event)) && event.kind !== 'No classes').sort(compareEvents);
  const dueToday = deadlines.filter((item) => item.dueDate === today && !isDone(item));
  const courseName = (id: string | null) => courses.find((course) => course.id === id)?.code || courses.find((course) => course.id === id)?.name || '—';
  return (
    <section aria-label="Today's Plan" data-testid="today-view">
      {problem && <p className="error" role="alert">{problem}</p>}
      {noClasses.map((event) => <p key={event.id} className="notice no-classes" data-testid="no-classes">No classes today: {event.title}</p>)}
      {plan.length === 0
        ? <p className="muted plan-empty">Nothing left on your plan today.</p>
        : (
          <div className="table-scroll">
            <table className="plan-table" data-testid="plan-table">
              <thead><tr><th scope="col">Task or event</th><th scope="col">{words.Course}</th><th scope="col">Time</th><th scope="col">What to do</th><th scope="col">Priority</th><th scope="col">Time needed</th><th scope="col">Completed</th></tr></thead>
              <tbody>
                {plan.map((event) => {
                  const minutes = minutesOf(event);
                  return (
                    <tr key={event.id} data-testid="plan-row">
                      <th scope="row"><Link to={`/calendar/event/${event.id}`}>{event.title}</Link> <JoinChip event={event} />{noClasses.length > 0 && event.kind === 'Class' && <span className="plan-flag"> Check this: today is marked no classes.</span>}
                        {overlaps.has(event.id) && <span className="plan-flag"> Overlaps {overlaps.get(event.id)}.</span>}</th>
                      {/* No course: a dash on a computer's table, nothing at all on a phone's card. */}
                      <td data-empty={event.courseId && courses.some((course) => course.id === event.courseId) ? undefined : 'true'}>{courseName(event.courseId)}</td>
                      <td>{describeTime(event)}{event.location && <span className="muted plan-where">{event.location}</span>}</td>
                      <td data-empty={event.whatToDo ? undefined : 'true'}>{event.whatToDo || '—'}</td>
                      <td data-label="Priority" data-empty={event.priority === 'Normal' ? 'true' : undefined}>{event.priority}</td>
                      <td data-label="Time needed" data-empty={minutes === null || event.kind === 'Class' ? 'true' : undefined}>{minutes === null || event.kind === 'Class' ? '—' : `${minutes} min`}</td>
                      <td data-label="Completed" className="plan-done-cell" data-empty={event.kind === 'Class' ? 'true' : undefined}>{event.kind === 'Class' ? '—' : <Completed event={event} onProblem={setProblem} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      {finished.length > 0 && (
        <p><button className="text-button" onClick={() => setShowFinished(!showFinished)}>{showFinished ? 'Hide' : 'Show'} {finished.length} finished today</button></p>
      )}
      {showFinished && (
        <ul className="plan-list">
          {finished.map((event) => (
            <li key={event.id}>{event.kind === 'Class' && !event.completed ? <span className="muted">Class</span> : <Completed event={event} onProblem={setProblem} />} <Link to={`/calendar/event/${event.id}`}>{event.title}</Link> <JoinChip event={event} /> <span className="muted">{describeTime(event)}</span></li>
          ))}
        </ul>
      )}
      <h2 className="plan-subhead">Due today</h2>
      {dueToday.length > 0
        ? <ul className="plan-list" data-testid="due-today">{dueToday.map((item) => <li key={item.id}><Link to={`/planner/${item.id}`}>{item.title}</Link> <span className="muted">{describeDue(item, now)}</span></li>)}</ul>
        : <p className="muted">Nothing is due today.</p>}
    </section>
  );
}

interface CellItem {
  id: string;
  to: string;
  title: string;
  when: string;
  color: string;
  done: boolean;
  noClasses: boolean;
  /** One of the five shared meanings, for a piece of work. Calendar entries are categories, not work. */
  status?: WorkStatus;
}

function MonthView({ month, items, today, selected, onSelect, onMonth, label, addTo }: { month: string; items: Map<string, CellItem[]>; today: string; selected: string; onSelect: (date: string) => void; onMonth: (month: string, day?: string) => void; label: string; addTo: (date: string) => string }) {
  const chosen = items.get(selected) ?? [];
  const grid = useRef<HTMLDivElement>(null);
  const help = useId();
  const [lastFocus, setLastFocus] = useState<{ date: string; month: string } | null>(null);
  const weeks = monthGrid(month);
  const dates = weeks.flat();
  const tabStop = lastFocus?.month === month && dates.includes(lastFocus.date) ? lastFocus.date
    : dates.includes(selected) ? selected : dates.find(date => monthOf(date) === month);
  const moveAcross = (event: KeyboardEvent<HTMLButtonElement>, date: string) => {
    const current = dates.indexOf(date);
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1
      : event.key === 'ArrowUp' ? -7 : event.key === 'ArrowDown' ? 7
        : event.key === 'Home' ? (event.ctrlKey ? -current : -(current % 7))
          : event.key === 'End' ? (event.ctrlKey ? dates.length - 1 - current : 6 - current % 7) : null;
    if (step === null || current < 0) return;
    event.preventDefault();
    const next = dates[Math.min(dates.length - 1, Math.max(0, current + step))];
    grid.current?.querySelector<HTMLButtonElement>(`[data-date="${next}"]`)?.focus();
  };
  return (
    <section aria-label={label} data-testid="month-view">
      <div className="month-head">
        <h2 data-testid="month-title">{words(`${month}-01`, { month: 'long', year: 'numeric' })}</h2>
        <div className="month-nav">
          <button className="button" onClick={() => onMonth(shiftMonth(month, -1))} aria-label="Previous month">Back</button>
          <button className="button" onClick={() => onMonth(monthOf(today), today)}>Today</button>
          <button className="button" onClick={() => onMonth(shiftMonth(month, 1))} aria-label="Next month">Next</button>
        </div>
      </div>
      <p className="sr-only" id={help}>Use arrow keys to move between dates, or Enter to select the date.</p>
      <div className="month-grid" ref={grid} role="grid" aria-describedby={help} aria-label={words(`${month}-01`, { month: 'long', year: 'numeric' })}>
        <div className="month-row month-weekdays" role="row">{WEEKDAYS.map((day) => <span key={day} role="columnheader">{day}</span>)}</div>
        {weeks.map((week) => (
          <div className="month-row" role="row" key={week[0]}>
            {week.map((date) => {
              const dayItems = items.get(date) ?? [];
              return (
                <button
                  key={date}
                  role="gridcell"
                  className="month-cell"
                  data-date={date}
                  data-outside={monthOf(date) !== month ? 'true' : undefined}
                  data-today={date === today ? 'true' : undefined}
                  data-selected={date === selected ? 'true' : undefined}
                  data-off={dayItems.some((item) => item.noClasses) ? 'true' : undefined}
                  aria-label={`${words(date, { weekday: 'long', month: 'long', day: 'numeric' })}, ${dayItems.length} ${dayItems.length === 1 ? 'item' : 'items'}`}
                  aria-selected={date === selected}
                  tabIndex={date === tabStop ? 0 : -1}
                  onFocus={() => setLastFocus({ date, month })}
                  onKeyDown={event => moveAcross(event, date)}
                  onClick={() => onSelect(date)}
                >
                  <b>{Number(date.slice(8))}</b>
                  <span className="month-chips">
                    {dayItems.slice(0, SHOWN_IN_CELL).map((item) => (
                      <span
                        key={item.id}
                        className="month-chip"
                        data-status={item.status}
                        data-done={item.done ? 'true' : undefined}
                        style={item.status ? undefined : ({ '--spine': item.color } as React.CSSProperties)}
                        title={item.status ? `${STATUS_LABEL[item.status]}: ${item.title}` : item.title}
                      >
                        {item.status && <span className="chip-mark" aria-hidden="true">{STATUS_MARK[item.status]}</span>}
                        <span className="chip-title">{item.title}</span>
                      </span>
                    ))}
                    {dayItems.length > SHOWN_IN_CELL && <span className="month-more">{dayItems.length - SHOWN_IN_CELL} more</span>}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="month-day" data-testid="selected-day">
        <div className="section-head">
          <h3>{words(selected, { weekday: 'long', month: 'long', day: 'numeric' })}</h3>
          <Link className="button" to={addTo(selected)}>Add here</Link>
        </div>
        {chosen.length > 0
          ? (
            <ul className="planner-list">
              {chosen.map((item) => (
                <li key={item.id} className="planner-row" style={{ '--spine': item.color } as React.CSSProperties} data-done={item.done ? 'true' : undefined}>
                  <span className="planner-main">
                    <Link to={item.to}>{item.title}</Link>
                    {item.status && (
                      <span className="status-tag" data-status={item.status} data-testid={`status-${item.status}`}>
                        <span aria-hidden="true">{STATUS_MARK[item.status]}</span>{STATUS_LABEL[item.status]}
                      </span>
                    )}
                    <span className="muted">{item.when}</span>
                  </span>
                </li>
              ))}
            </ul>
          )
          : <p className="muted">Nothing on this day.</p>}
      </div>
    </section>
  );
}

/** One tap to the meeting, straight from the calendar. The full address stays on the event page. */
function JoinChip({ event }: { event: CalendarEvent }) {
  const meeting = event.details?.meeting;
  if (!meeting) return null;
  return (
    <a className="join-chip" href={meeting.url} target="_blank" rel="noopener noreferrer" aria-label={`${PROVIDER_ACTION[meeting.provider]}: ${event.title}`}>
      Join
    </a>
  );
}

/** Where to show for an event: a real place, "Online" for a meeting, never a raw web address. */
const placeOf = (event: CalendarEvent) => (event.details ? event.details.place || (event.details.meeting ? 'Online' : '') : event.location);

export function CalendarPage() {
  const { level } = useSchool();
  const googleAllowed = allowsAccounts(level);
  const words = useSchoolWords();
  const [params, setParams] = useSearchParams();
  const today = localNow().date;
  const view = (CALENDAR_VIEWS.some((entry) => entry.key === params.get('view')) ? params.get('view') : 'today') as View;
  const courseFilter = params.get('course') ?? '';
  const requestedDay = params.get('day') ?? '';
  const requestedMonth = params.get('month') ?? '';
  const day = isValidDate(requestedDay) ? requestedDay : '';
  const month = isValidDate(`${requestedMonth}-01`) ? requestedMonth : monthOf(day || today);
  const selected = view === 'today' ? today : day || (month === monthOf(today) ? today : `${month}-01`);
  const [googleReady, setGoogleReady] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [updateNote, setUpdateNote] = useState('');
  const { data, error } = useLive(async () => {
    const [events, planner, courses, connection] = await Promise.all([listCalendarEvents(), listPlannerItems(), listAllCourses(), getGoogleConnection()]);
    return { events, planner, courses, connection };
  }, []);
  const connected = googleAllowed && Boolean(data?.connection);
  useEffect(() => {
    if (!connected) return;
    let active = true;
    prepareGoogle().then(() => { if (active) setGoogleReady(true); }, () => undefined);
    return () => { active = false; };
  }, [connected]);
  // Google's permission lasts about an hour, so while it's still good the calendar updates by itself.
  const lastSync = data?.connection?.lastSync ?? 0;
  useEffect(() => {
    if (!connected || !hasGoogleAccess() || Date.now() - lastSync < AUTO_UPDATE_MS) return;
    getLatestFromGoogle().then((report) => { if (report) setUpdateNote(reportWords(report)); }, () => undefined);
  }, [connected, lastSync]);
  const getLatest = () => {
    setUpdating(true);
    setUpdateNote('');
    // Nothing is awaited before this call, so Google's window opens as part of the tap itself.
    getLatestFromGoogle(getActiveAccount()?.email).then(
      (report) => { if (report) setUpdateNote(reportWords(report)); },
      (problem: unknown) => {
        if (!(problem instanceof CalendarError && problem.cancelled)) setUpdateNote(problem instanceof Error ? problem.message : "Google Calendar couldn't be updated.");
      },
    ).finally(() => setUpdating(false));
  };
  if (error) return <div className="page"><h1>Study Forge Calendar</h1><p className="error" role="alert">Your calendar couldn't be loaded. {error.message}</p></div>;
  if (!data) return <p className="page muted">Loading…</p>;
  const { courses } = data;
  const change = (next: Record<string, string>) => {
    const merged = new URLSearchParams(params);
    Object.entries(next).forEach(([key, value]) => (value ? merged.set(key, value) : merged.delete(key)));
    setParams(merged, { replace: true });
  };
  const events = visibleEvents(data.events).filter((event) => !courseFilter || event.courseId === courseFilter || event.kind === 'No classes');
  const planner = data.planner.filter((item) => !courseFilter || item.courseId === courseFilter);
  const colorOf = (id: string | null) => courses.find((course) => course.id === id)?.color ?? 'var(--line)';

  const planItems = new Map<string, CellItem[]>();
  for (const event of [...events].sort(compareEvents)) {
    const list = planItems.get(event.date) ?? [];
    list.push({ id: event.id, to: `/calendar/event/${event.id}`, title: event.kind === 'No classes' ? `No classes: ${event.title}` : event.title, when: [event.kind === 'No classes' ? 'No classes' : describeTime(event), placeOf(event)].filter(Boolean).join(', '), color: event.kind === 'No classes' ? 'var(--danger)' : colorOf(event.courseId), done: event.completed, noClasses: event.kind === 'No classes' });
    planItems.set(event.date, list);
  }
  const now = localNow();
  const deadlineItems = new Map<string, CellItem[]>();
  for (const item of planner.filter((entry) => entry.dueDate).sort((a, b) => a.dueTime.localeCompare(b.dueTime))) {
    const list = deadlineItems.get(item.dueDate) ?? [];
    list.push({ id: item.id, to: `/planner/${item.id}`, title: item.title, when: `${item.type}. ${describeDue(item, now)}`, color: colorOf(item.courseId), done: isDone(item), noClasses: false, status: workStatus(item, now.date) });
    deadlineItems.set(item.dueDate, list);
    // The Plan Calendar is the one that shows everything, so deadlines sit beside classes there too.
    planItems.set(item.dueDate, [...(planItems.get(item.dueDate) ?? []), list[list.length - 1]]);
  }

  return (
    <div className="page calendar-page">
      <header className="workspace-page-head calendar-head">
        <div><span className="workspace-eyebrow">Plan</span><h1>Study Forge Calendar</h1>
          <p className="muted">Your classes, plans and due dates in one place. Plan Calendar shows everything together. Deadline Calendar shows only what’s due.</p>
        </div>
        <div className="calendar-actions" data-tour="calendar-add">
          <Link className="button primary" to={scopedPath(`/calendar/event/new?date=${selected}`, courseFilter)}>Add to calendar</Link>
          {connected && <button className="button" onClick={getLatest} disabled={updating || !googleReady}>{updating ? 'Refreshing…' : 'Refresh calendars'}</button>}
        </div>
      </header>
      <CalendarViewLinks active={view} />
      {updateNote && <p className="notice" role="status" data-testid="calendar-update-note">{updateNote}</p>}
      <div className="calendar-tools">
        <label className="calendar-filter">{words.Course}
          <select aria-label={words.Course} value={courseFilter} onChange={(event) => change({ course: event.target.value })}>
            <option value="">All {words.courses}</option>
            {courses.filter((course) => course.status !== 'trashed').map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
          </select>
        </label>
      </div>
      {view === 'today' && <TodayView events={events} deadlines={planner} courses={courses} today={today} />}
      {view === 'plan' && <MonthView label="Plan Calendar" month={month} items={planItems} today={today} selected={selected} onSelect={date => change({ day: date, month })} onMonth={(next, date) => change({ month: next, day: date ?? '' })} addTo={(date) => scopedPath(`/calendar/event/new?date=${date}`, courseFilter)} />}
      {view === 'deadlines' && <MonthView label="Deadline Calendar" month={month} items={deadlineItems} today={today} selected={selected} onSelect={date => change({ day: date, month })} onMonth={(next, date) => change({ month: next, day: date ?? '' })} addTo={(date) => scopedPath(`/planner/new?date=${date}`, courseFilter)} />}
      {/* Set-up choices are used now and then, so the calendar itself comes first. */}
      <nav className="workspace-tools" aria-label="Calendar tools">
        {(connected || googleAllowed) && <Link className="button" to="/calendar/google">{connected ? 'Google Calendar' : 'Connect Google Calendar'}</Link>}
        <Link className="button" to="/calendar/sync">Sync to another calendar</Link>
        {level === 'college' && <Link className="button" to="/calendar/campus">New to campus?</Link>}
      </nav>
    </div>
  );
}
