import { useState } from 'react';
import { Link } from 'react-router-dom';
import { assignmentGoogleFile } from '../data/assignmentGoogleFile';
import { nextStep } from '../data/dashboard';
import { cleanSteps } from '../data/stepRules';
import { addDays, describeTime } from '../data/calendarRules';
import { formatDay } from '../data/dateFormat';
import { markPlannerDone } from '../data/planner';
import { describeDue, groupOf, isDone } from '../data/plannerRules';
import type { CalendarEvent, Course, Material, PlannerItem } from '../data/types';
import './DailyHomePlan.css';

const KEY = 'study-forge-work-days-v1';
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

export function DailyHomePlan({ now, classes, events, work, courses, materials, schoolIsClosed, closures = [], startingId }: {
  now: Day; classes: HomeClass[]; events: CalendarEvent[]; work: PlannerItem[]; courses: Course[]; materials: Material[]; schoolIsClosed: boolean;
  /** Names of today's "No classes" calendar entries, so the notice says why. */
  closures?: string[];
  /** The item the big Start button already opens, so it isn't suggested a second time right below. */
  startingId?: string;
}) {
  const [planned, setPlanned] = useState(readPlan);
  const [error, setError] = useState('');
  const tomorrow = addDays(now.date, 1);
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
  const agenda = [...calendar, ...classRows].sort((a, b) => a.startTime.localeCompare(b.startTime) || a.title.localeCompare(b.title));
  const next = agenda.find(item => item.startTime && item.startTime >= now.time);
  const open = work.filter(item => !item.hiddenFromList && !isDone(item));
  const pastDue = open.filter(item => item.dueDate && groupOf(item, now) === 'overdue');
  const due = open.filter(item => item.dueDate === now.date && !pastDue.includes(item));
  const dated = new Set([...due, ...pastDue].map(item => item.id));
  const other = open.filter(item => !dated.has(item.id));
  const chosen = other.filter(item => planned[item.id] === now.date);
  const carry = other.filter(item => planned[item.id] && planned[item.id] < now.date);
  const later = other.filter(item => planned[item.id] > now.date);
  const candidates = other.filter(item => !planned[item.id]);
  const lookAhead = open.filter(item => item.dueDate > now.date).slice(0, 3);
  const sourceById = new Map(materials.map(file => [file.id, file]));
  const suggestion = pastDue[0] ?? due[0] ?? chosen[0] ?? lookAhead[0] ?? candidates[0];
  const suggestedStep = suggestion && cleanSteps(suggestion.steps).find(step => !step.done && (!step.targetDate || step.targetDate <= now.date));
  const suggestionWhy = suggestion && (pastDue.includes(suggestion) ? 'This deadline has already passed.'
    : due.includes(suggestion) ? 'This is due today.' : chosen.includes(suggestion) ? 'You planned to work on this today.'
    : suggestion.dueDate ? describeDue(suggestion, now) + '.' : 'This is open and has no deadline.');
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
      setError('');
    } catch { setError('This plan will last until you close this tab. This browser did not let Study Forge save it.'); }
  };
  function task(item: PlannerItem, action: 'done' | 'choose' = 'done') {
    const key = 'day-task-' + item.id;
    return <li key={item.id} className="daily-home-row daily-home-work-item">
      <div>
        <Link className="daily-home-title" to={'/planner/' + encodeURIComponent(item.id)}>{item.title}</Link>
        <small className="muted">{[item.courseId && courseNames.get(item.courseId), item.type, item.dueDate ? describeDue(item, now) : 'No deadline'].filter(Boolean).join(' · ')}</small>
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
  return <section className="daily-home" aria-label="Daily homepage" data-testid="daily-home" data-full-dashboard>
    <section className="dash-card daily-home-card" aria-labelledby="daily-home-schedule">
      <div className="section-head"><h2 id="daily-home-schedule">Today’s schedule</h2><Link className="button" to="/calendar">See full calendar</Link></div>
      {schoolIsClosed && <p className="notice" data-testid="no-classes-today">{closures.length ? `No classes today: ${closures.join(', ')}.` : 'No classes today.'} Other calendar plans are still shown below.</p>}
      {agenda.length ? <ul className="plain-list daily-home-list">{agenda.map(item => <li key={item.key} className="daily-home-row">
        <div><small className="muted">{item.startTime ? describeTime(item) : item.kind === 'Class' ? 'No time entered' : 'All day'}</small>
          <Link className="daily-home-title" to={item.to}>{item.title}</Link>
          <small className="muted">{[item.kind, item.place].filter(Boolean).join(' · ')}</small></div>
        {item.key === next?.key && <span className="daily-home-next">Up next</span>}
      </li>)}</ul> : <p className="muted">No {schoolIsClosed ? 'other ' : ''}plans on the calendar today.</p>}
      <p className="daily-home-actions"><Link className="button" to="/calendar/my-schedule">My Schedule</Link></p>
      {/* What's coming up is in Upcoming deadlines below, so it isn't listed here too. */}
    </section>
    <section className="dash-card daily-home-card" aria-labelledby="daily-home-work">
      <div className="section-head"><h2 id="daily-home-work">Work to do</h2><Link className="button" to="/planner/new">Add work</Link></div>
      <p className="muted small">Pick a day to work on each task. Your due dates don’t change.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {suggestion && (suggestion.id !== startingId || suggestedStep) && <div className="daily-home-suggestion" aria-label="Suggested work">
        <h3>Suggested next step</h3>
        <p><strong>{suggestedStep?.title || nextStep(suggestion)}</strong> · <Link to={'/planner/' + encodeURIComponent(suggestion.id)}>{suggestion.title}</Link></p>
        <p className="muted small">{suggestionWhy}</p>
        {resumeLinks(suggestion)}
      </div>}
      {pastDue.length > 0 && workGroup('Overdue', pastDue, '', 'overdue')}
      {workGroup('Due today', due, 'No work due today.')}
      {workGroup('Work on today', chosen, 'Choose a task below to work on today.')}
      {carry.length > 0 && workGroup('Planned earlier', carry, '')}
      {later.length > 0 && workGroup('Planned for later', later, '')}
      {/* Open while nothing is picked for today, since the line above points here. */}
      {candidates.length > 0 && <details className="daily-home-work-group" open={chosen.length === 0}>
        <summary>Choose work to plan</summary>
        <ul className="plain-list">{candidates.slice(0, 12).map(item => task(item, 'choose'))}</ul>
        {candidates.length > 12 && <p className="muted small">Showing 12 items. See the Planner for the full list.</p>}
      </details>}
      <p className="daily-home-actions"><Link className="button" to="/planner">See all work</Link></p>
    </section>
  </section>;
}
