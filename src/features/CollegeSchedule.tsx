import { Link, useSearchParams } from 'react-router-dom';
import { CalendarViewLinks } from '../components/WorkspaceViewLinks';
import { ScheduleActions } from '../components/ScheduleActions';
import { listCalendarEvents } from '../data/calendar';
import { addDays, classClosures, classOverlaps, compareEvents, describeTime, visibleEvents, weekdayOf } from '../data/calendarRules';
import { PROVIDER_ACTION } from '../data/eventDetails';
import { cleanMeetingUrl } from '../data/scheduleLinks';
import { formatDay } from '../data/dateFormat';
import { isValidDate, localNow } from '../data/plannerRules';
import { listSpecialDays, specialOn } from '../data/specialDays';
import { getTimetable } from '../data/timetable';
import { useLive } from '../data/useLive';

const mondayOf = (date: string) => addDays(date, -((weekdayOf(date) + 6) % 7));

export function CollegeSchedule() {
  const [params, setParams] = useSearchParams();
  const today = localNow().date;
  const selected = params.get('day') ?? '';
  const start = mondayOf(isValidDate(selected) ? selected : today);
  const end = addDays(start, 6);
  const changeWeek = (day: string) => {
    const next = new URLSearchParams(params);
    next.set('day', day);
    setParams(next);
  };
  const { data, error } = useLive(async () => {
    const [events, legacy, specialDays] = await Promise.all([listCalendarEvents(), getTimetable(), listSpecialDays()]);
    return { events, legacy, specialDays };
  });
  const events = data?.events ?? [];
  const course = params.get('course');
  const closed = new Set(classClosures(events));
  const dates = visibleEvents(events).filter(event => event.kind === 'Class'
    && event.date >= start && event.date <= end && !closed.has(event.date)
    && specialOn(data?.specialDays ?? [], event.date)?.effect !== 'no-classes'
    && (!course || event.courseId === course)).sort(compareEvents);
  const overlaps = classOverlaps(dates);
  const format = { month: 'short', day: 'numeric', year: 'numeric' } as const;
  const weekLabel = `${formatDay(start, format)} – ${formatDay(end, format)}`;
  const time = (event: typeof dates[number]) => event.startTime ? describeTime(event) : 'No time entered';

  return <>
    <div className="page timetable-screen">
      <h1>My Schedule</h1>
      <CalendarViewLinks active="schedule" />
      <p className="muted page-lead">Your saved course meetings by day, time, and location.</p>
      <ScheduleActions canPrint={dates.length > 0} />
      <section aria-labelledby="schedule-week-heading">
        <h2 id="schedule-week-heading">Week of {formatDay(start, format)}</h2>
        <div className="row-actions">
          <button type="button" className="button" onClick={() => changeWeek(addDays(start, -7))}>Previous week</button>
          <button type="button" className="button" onClick={() => changeWeek(today)}>This week</button>
          <button type="button" className="button" onClick={() => changeWeek(addDays(start, 7))}>Next week</button>
        </div>
        <label>Jump to a week<input type="date" value={isValidDate(selected) ? selected : today} onChange={event => {
          if (isValidDate(event.target.value)) changeWeek(event.target.value);
        }} /></label>
        {error ? <p className="error" role="alert">Couldn’t load your class meetings. {error.message}</p>
          : !data ? <p className="muted" role="status">Loading class meetings…</p>
          : !dates.length ? <p className="muted">No class meetings saved for this week.</p>
          : Array.from({ length: 7 }, (_, offset) => {
            const date = addDays(start, offset);
            const meetings = dates.filter(event => event.date === date);
            return meetings.length > 0 && <section key={date} className="dash-card">
              <h3>{formatDay(date, { weekday: 'long', month: 'short', day: 'numeric' })}</h3>
              <ul className="plain-list">{meetings.map(event => <li key={event.id}>
                <Link to={'/calendar/event/' + encodeURIComponent(event.id)}>{event.title}</Link>
                <p className="muted small">{[time(event), event.section ? `Section ${event.section}` : '', event.location || (event.details?.meeting ? 'Online' : '')].filter(Boolean).join(' · ')}</p>
                {overlaps.has(event.id) && <p className="small plan-flag" data-testid="class-overlap">Overlaps {overlaps.get(event.id)}. Check the times.</p>}
                {event.details?.meeting && cleanMeetingUrl(event.details.meeting.url) && <a className="button" href={event.details.meeting.url} target="_blank" rel="noopener noreferrer">{PROVIDER_ACTION[event.details.meeting.provider]}</a>}
              </li>)}</ul>
            </section>;
          })}
      </section>
      {data?.legacy && <p><Link className="button" to="/schedule/saved-timetable">Open my previously saved timetable</Link></p>}
    </div>
    {dates.length > 0 && <article className="timetable-print" data-testid="schedule-print">
      <h1>My Schedule</h1>
      <table><caption>{weekLabel}</caption>
        <thead><tr><th scope="col">Day</th><th scope="col">Time</th><th scope="col">Course and location</th></tr></thead>
        <tbody>{dates.map(event => <tr key={event.id}>
          <th scope="row">{formatDay(event.date, { weekday: 'short', month: 'short', day: 'numeric' })}</th>
          <td>{time(event)}</td><td>{event.title}{event.section && <> · Section {event.section}</>}{event.location ? <><br />{event.location}</> : event.details?.meeting && <><br />Online</>}</td>
        </tr>)}</tbody>
      </table>
    </article>}
  </>;
}
