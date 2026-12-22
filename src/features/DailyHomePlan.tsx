import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { assignmentGoogleFile } from '../data/assignmentGoogleFile';
import { cleanSteps } from '../data/stepRules';
import { addDays, clashesInDay, describeTime } from '../data/calendarRules';
import { formatDay } from '../data/dateFormat';
import { markPlannerDone } from '../data/planner';
import { describeDue, groupOf, isDone } from '../data/plannerRules';
import { PLANS_CHANGED, WORK_DAYS_KEY as KEY, plansChanged } from '../data/plans';
import type { PlanSession } from '../data/studyPlanRules';
import type { CalendarEvent, Course, Material, PlannerItem } from '../data/types';
import './DailyHomePlan.css';

type Day = { date: string; time: string };
export type HomeClass = { key: string; title: string; courseId: string; startTime: string; endTime: string };
type AgendaItem = { key: string; title: string; courseId: string | null; startTime: string; endTime: string; place: string; kind: string; to: string };
function readPlan(): Record<string, string> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([id, date]) => id.length <= 200 && typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(date))) as Record<string, string>;
  } catch { return {}; }
}

const WEEK_ROWS = 8;

export function DailyHomePlan({ now, classes, events, work, courses, materials, schoolIsClosed, closures = [], week = [], orderNote, suggested = [], sessions = [] }: {
  now: Day; classes: HomeClass[]; events: CalendarEvent[]; work: PlannerItem[]; courses: Course[]; materials: Material[]; schoolIsClosed: boolean;
  /** Names of today's "No classes" calendar entries, so the notice says why. */
  closures?: string[];
  /** Work due in the next 7 days, in the student's own Planner order. */
  week?: PlannerItem[];
  /** How that order was chosen, when there's more than one thing in it. */
  orderNote?: ReactNode;
  /** Today's study plan times still ahead. Suggestions only: nothing is on the calendar. */
  suggested?: { key: string; title: string; startTime: string; endTime: string }[];
  /** Every upcoming study plan time, so a piece of work shows when to do it beside when it's due. */
  sessions?: PlanSession[];
}) {
  const [planned, setPlanned] = useState(readPlan);
  const [error, setError] = useState('');
  // Another device's plan arriving through sync shows up without a reload.
  useEffect(() => {
    const reread = () => setPlanned(readPlan());
    window.addEventListener(PLANS_CHANGED, reread);
    return () => window.removeEventListener(PLANS_CHANGED, reread);
  }, []);
  const studyTime = (id: string) => {
    const session = sessions.find(entry => entry.itemId === id);
    if (!session) return '';
    const day = session.date === now.date ? 'today' : formatDay(session.date, { weekday: 'long' });
    return 'Suggested study time: ' + day + ', ' + describeTime(session);
  };
  const tomorrow = addDays(now.date, 1);
  const stepNow = (item: PlannerItem) => cleanSteps(item.steps).find(step => !step.done && (!step.targetDate || step.targetDate <= now.date));
  const courseNames = new Map(courses.map(course => [course.id, course.name]));
  const upcoming = events.filter(event => !event.hidden && !event.completed && event.date === now.date && event.kind !== 'No classes'
    && !(schoolIsClosed && event.kind === 'Class'));
  const calendar: AgendaItem[] = upcoming.map(event => ({
    key: event.id, title: event.title, courseId: event.courseId, startTime: event.startTime, endTime: event.endTime,
    place: event.location, kind: event.kind, to: '/calendar/event/' + encodeURIComponent(event.id),
  }));
  const classRows: AgendaItem[] = schoolIsClosed ? [] : classes.filter(slot => !calendar.some(event =>
    event.kind === 'Class' && event.courseId === slot.courseId && event.startTime === slot.startTime))
    .map(slot => ({ ...slot, kind: 'Class', place: '', to: '/courses/' + encodeURIComponent(slot.courseId) }));
  const ideas: AgendaItem[] = suggested.map(session => ({ key: 'idea-' + session.key, title: session.title, courseId: null,
    startTime: session.startTime, endTime: session.endTime, place: '', kind: 'Suggested study time', to: '' }));
  const agenda = [...calendar, ...classRows, ...ideas].sort((a, b) => a.startTime.localeCompare(b.startTime) || a.title.localeCompare(b.title));
  const next = agenda.find(item => item.startTime && item.startTime >= now.time);
  const open = work.filter(item => !item.hiddenFromList && !isDone(item));
  const pastDue = open.filter(item => item.dueDate && groupOf(item, now) === 'overdue');
  const due = open.filter(item => item.dueDate === now.date && !pastDue.includes(item));
  const dated = new Set([...due, ...pastDue].map(item => item.id));
  const other = open.filter(item => !dated.has(item.id));
  const chosen = other.filter(item => planned[item.id] === now.date);
  const carry = other.filter(item => planned[item.id] && planned[item.id] < now.date);
  const later = other.filter(item => planned[item.id] > now.date);
  const unplanned = other.filter(item => !planned[item.id]);
  // Each piece of work is listed once on Today: here if it's due this week, or further down if not.
  const soon = week.filter(item => unplanned.includes(item));
  const candidates = unplanned.filter(item => !soon.includes(item));
  const sourceById = new Map(materials.map(file => [file.id, file]));
  // Only a step the student wrote is worth its own box. The work itself is already in the list.
  const suggestion = [...pastDue, ...due, ...chosen, ...soon].find(item => stepNow(item));
  const suggestedStep = suggestion && stepNow(suggestion);
  function resumeLinks(item: PlannerItem) {
    const draft = assignmentGoogleFile(item.googleWorkUrl);
    const sources = (item.materialIds ?? []).flatMap(id => sourceById.get(id) ?? []).slice(0, 2);
    if (!draft && !sources.length) return null;
    return <div className="daily-home-controls daily-home-sources">
      {draft && <a className="button" href={draft.url} target="_blank" rel="noopener noreferrer" aria-label={'Open saved work for ' + item.title + ' (new tab)'}>Open saved work</a>}
      {sources.map(file => <Link key={file.id} className="button" to={'/files/' + encodeURIComponent(file.id)}>{file.name}</Link>)}
    </div>;
  }
  const changeDay = (id: string, day: string) => {
    const value = { ...planned };
    if (day) value[id] = day;
    else delete value[id];
    setPlanned(value);
    try {
      localStorage.setItem(KEY, JSON.stringify(value));
      plansChanged();
      setError('');
    } catch { setError('This plan will last until you close this tab. This browser did not let Study Forge save it.'); }
  };
  function task(item: PlannerItem, action: 'done' | 'choose' = 'done') {
    const key = 'day-task-' + item.id;
    return <li key={item.id} className="daily-home-row daily-home-work-item">
      <div>
        <Link className="daily-home-title" to={'/planner/' + encodeURIComponent(item.id)}>{item.title}</Link>
        <small className="muted">{[item.courseId && courseNames.get(item.courseId), item.type, item.priority === 'High' ? 'High priority' : '', item.dueDate ? describeDue(item, now) : 'No deadline'].filter(Boolean).join(' · ')}</small>
        {studyTime(item.id) && <small className="muted daily-home-study-time">{studyTime(item.id)}</small>}
        {/* Saved Google work and attached files open right from the row. */}
        {resumeLinks(item)}
      </div>
      <div className="daily-home-controls">
        <label htmlFor={key} className="daily-home-sr">Work day for {item.title}</label>
        <select id={key} value={planned[item.id] ?? ''} onChange={event => changeDay(item.id, event.target.value)}>
          <option value="">Plan work</option>
          <option value={now.date}>Work today</option>
          <option value={tomorrow}>Work tomorrow</option>
          {planned[item.id] && ![now.date, tomorrow].includes(planned[item.id]) && <option value={planned[item.id]} disabled>{formatDay(planned[item.id], { month: 'short', day: 'numeric' })}</option>}
        </select>
        {action === 'done' && <button className="button" type="button" aria-label={'Mark ' + item.title + ' done'} onClick={() => {
          setError('');
          void markPlannerDone(item.id).catch(() => setError('Could not mark that task done. Try again.'));
        }}>Done</button>}
      </div>
    </li>;
  }
  function workGroup(label: string, items: PlannerItem[], empty: string, testId?: string) {
    return <div className={testId === 'overdue' ? 'daily-home-work-group daily-home-overdue' : 'daily-home-work-group'} data-testid={testId}>
      <h3>{label}</h3>
      {items.length ? <ul className="plain-list">{items.map(item => task(item))}</ul> : <p className="muted small">{empty}</p>}
    </div>;
  }
  const clashes = clashesInDay([...calendar, ...classRows]);
  return <section className="daily-home" aria-label="Daily homepage" data-testid="daily-home" data-full-dashboard>
    <section className="dash-card daily-home-card" aria-labelledby="daily-home-schedule">
      <div className="section-head"><h2 id="daily-home-schedule">Today’s schedule</h2><Link className="button" to="/calendar">See full calendar</Link></div>
      {schoolIsClosed && <p className="notice" data-testid="no-classes-today">{closures.length ? `No classes today: ${closures.join(', ')}.` : 'No classes today.'} Other calendar plans are still shown below.</p>}
      {agenda.length ? <ul className="plain-list daily-home-list">{agenda.map(item => <li key={item.key} className={item.kind === 'Suggested study time' ? 'daily-home-row daily-home-idea' : 'daily-home-row'}>
        <div><small className="muted">{item.startTime ? describeTime(item) : item.kind === 'Class' ? 'No time entered' : 'All day'}</small>
          {item.kind === 'Suggested study time' ? <span className="daily-home-title">{item.title}</span> : <Link className="daily-home-title" to={item.to}>{item.title}</Link>}
          <small className="muted">{[item.kind, item.place].filter(Boolean).join(' · ')}</small>
          {clashes.has(item.key) && <small className="plan-flag" data-testid="today-clash">Same time as {clashes.get(item.key)}</small>}</div>
        {item.key === next?.key && <span className="daily-home-next">Up next</span>}
      </li>)}</ul> : <p className="muted">No {schoolIsClosed ? 'other ' : ''}plans on the calendar today.</p>}
      {ideas.length > 0 && <p className="muted small">Suggested times come from your study plan. They aren’t on your calendar.</p>}
      <p className="daily-home-actions"><Link className="button" to="/calendar/study-plan">View study plan</Link><Link className="button" to="/calendar/my-schedule">My Schedule</Link></p>
    </section>
    <section className="dash-card daily-home-card" aria-labelledby="daily-home-work">
      <div className="section-head"><h2 id="daily-home-work">Work to do</h2><Link className="button" to="/planner/new">Add work</Link></div>
      <p className="muted small">Pick a day to work on each task. Your due dates don’t change.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {suggestion && suggestedStep && <div className="daily-home-suggestion" aria-label="Suggested work">
        <h3>Suggested next step</h3>
        <p><strong>{suggestedStep.title}</strong> · <Link to={'/planner/' + encodeURIComponent(suggestion.id)}>{suggestion.title}</Link></p>
      </div>}
      {pastDue.length > 0 && workGroup('Overdue', pastDue, '', 'overdue')}
      <div className="daily-home-week" data-testid="due-soon">
        {workGroup('Due today', due, 'No work due today.')}
        {(chosen.length > 0 || soon.length + candidates.length > 0) && workGroup('Work on today', chosen, 'Pick “Work today” on any task below.')}
        {workGroup('Due in the next 7 days', soon.slice(0, WEEK_ROWS), due.length > 0 || chosen.length > 0 ? 'Nothing else is due this week.' : 'Nothing due in the next 7 days.')}
        {soon.length > WEEK_ROWS && <p className="muted small">And {soon.length - WEEK_ROWS} more in your Planner.</p>}
        {orderNote}
      </div>
      {carry.length > 0 && workGroup('Planned earlier', carry, '')}
      {later.length > 0 && workGroup('Planned for later', later, '')}
      {candidates.length > 0 && <details className="daily-home-work-group">
        <summary>Later, or no date ({candidates.length})</summary>
        <ul className="plain-list">{candidates.slice(0, 12).map(item => task(item, 'choose'))}</ul>
        {candidates.length > 12 && <p className="muted small">Showing 12 items. See the Planner for the full list.</p>}
      </details>}
      <p className="daily-home-actions"><Link className="button" to="/planner">See all work</Link></p>
    </section>
  </section>;
}
