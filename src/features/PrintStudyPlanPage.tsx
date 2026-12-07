import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { listCalendarEvents } from '../data/calendar';
import { addDays, describeTime, formatTime, weekdayOf } from '../data/calendarRules';
import { formatDay } from '../data/dateFormat';
import { listPlannerItems } from '../data/planner';
import { isDone, isValidDate, localNow } from '../data/plannerRules';
import { useLive } from '../data/useLive';

const dayLabel = (date: string) => formatDay(date, { weekday: 'long', month: 'short', day: 'numeric' });
type PrintItem = { id: string; date: string; startTime: string; endTime: string; title: string; label: string; draft?: boolean };

export function PrintStudyPlanPage() {
  const [params] = useSearchParams();
  const requested = params.get('date') ?? localNow().date;
  const anchor = isValidDate(requested) ? requested : localNow().date;
  const [start, setStart] = useState(() => addDays(anchor, -((weekdayOf(anchor) + 6) % 7)));
  const [events, setEvents] = useState(true);
  const [deadlines, setDeadlines] = useState(true);
  const [draft, setDraft] = useState<PrintItem[]>([]);
  const [date, setDate] = useState(anchor);
  const [title, setTitle] = useState('');
  const [begin, setBegin] = useState('');
  const [end, setEnd] = useState('');
  const [failure, setFailure] = useState('');
  const { data, error } = useLive(async () => {
    const [calendar, planner] = await Promise.all([listCalendarEvents(), listPlannerItems()]);
    return { calendar, planner };
  });
  const days = isValidDate(start) ? Array.from({ length: 7 }, (_, index) => addDays(start, index)) : [];
  const all: PrintItem[] = [
    ...(events ? data?.calendar.filter((item) => !item.hidden && !item.completed && !item.plannerItemId).map((item) => ({ ...item, label: item.kind })) ?? [] : []),
    ...(deadlines ? data?.planner.filter((item) => !item.hiddenFromList && !isDone(item)).map((item) => ({
      id: item.id, date: item.dueDate, startTime: item.dueTime, endTime: '', title: item.title, label: 'Due',
    })) ?? [] : []),
    ...draft,
  ];
  return (
    <div className="page print-study-plan">
      <div className="study-plan-controls">
        <Link to="/calendar">Back to Calendar</Link>
        <h1>Printable study schedule</h1>
        <p className="muted">Choose a week and include Calendar events, Planner deadlines, or both. Study blocks you add here stay with this printout.</p>
        {error && <p role="alert" className="error">Calendar or Planner items couldn’t be loaded. You can still add blocks to this printout.</p>}
        <div className="inline-form">
          <label>Week starts<input type="date" value={start} onChange={(event) => { setStart(event.target.value); setDate(event.target.value); setFailure(''); }} /></label>
          <button className="button primary" type="button" disabled={!days.length || !data && !error} onClick={() => window.print()}>Print or save as PDF</button>
        </div>
        <div className="session-actions">
          <label><input type="checkbox" checked={events} onChange={(event) => setEvents(event.target.checked)} /> Calendar events</label>
          <label><input type="checkbox" checked={deadlines} onChange={(event) => setDeadlines(event.target.checked)} /> Planner deadlines</label>
        </div>
        <details className="bulk-paste">
          <summary>Add a block for this printout</summary>
          <form className="card-form" onSubmit={(event) => {
            event.preventDefault();
            if (!title.trim() || !days.includes(date) || (end && (!begin || end <= begin))) {
              setFailure('Enter a block name and a date this week. An end time must follow a start time.');
              return;
            }
            setDraft((current) => [...current, { id: crypto.randomUUID(), date, startTime: begin, endTime: end, title: title.trim(), label: 'Study block', draft: true }]);
            setTitle('');
            setFailure('');
          }}>
            <label>Block name<input value={title} maxLength={180} onChange={(event) => setTitle(event.target.value)} /></label>
            <div className="form-row">
              <label>Block date<input type="date" min={days[0]} max={days.at(-1)} value={date} onChange={(event) => setDate(event.target.value)} /></label>
              <label>Start time<input type="time" value={begin} onChange={(event) => setBegin(event.target.value)} /></label>
              <label>End time<input type="time" value={end} onChange={(event) => setEnd(event.target.value)} /></label>
            </div>
            <button className="button" type="submit">Add study block</button>
            {failure && <p role="alert" className="error">{failure}</p>}
          </form>
        </details>
      </div>
      {days.length > 0 && <section className="study-plan-sheet" aria-label="Weekly schedule preview">
        <h2>Study schedule</h2>
        <p className="muted">{dayLabel(days[0])} through {dayLabel(days[6])}</p>
        {days.map((day) => {
          const rows = all.filter((item) => item.date === day).sort((a, b) => a.startTime.localeCompare(b.startTime) || a.title.localeCompare(b.title));
          return <section key={day} className="study-plan-day">
            <h3>{dayLabel(day)}</h3>
            {rows.length ? <ul>{rows.map((item) => <li key={item.id}>
              <strong>{item.title}</strong> <span>{item.label} · {item.label === 'Due' ? item.startTime ? formatTime(item.startTime) : 'Due that day' : describeTime(item)}</span>
              {item.draft && <button type="button" className="text-button study-plan-controls" aria-label={`Remove ${item.title}`} onClick={() => setDraft((current) => current.filter((entry) => entry.id !== item.id))}>Remove</button>}
            </li>)}</ul> : <p className="study-plan-blank">______________________________</p>}
          </section>;
        })}
      </section>}
    </div>
  );
}
