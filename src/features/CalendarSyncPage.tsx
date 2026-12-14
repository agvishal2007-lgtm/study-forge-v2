import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { GoogleScheduleExport } from '../components/GoogleScheduleExport';
import { listCalendarEvents, type NewClass } from '../data/calendar';
import { weekdayOf } from '../data/calendarRules';
import { formatDay } from '../data/dateFormat';
import { localNow } from '../data/plannerRules';
import { downloadScheduleCalendar } from '../data/scheduleCalendar';
import { allowsAccounts, useSchool } from '../data/schoolLevel';
import type { CalendarKind } from '../data/types';
import { useLive } from '../data/useLive';

const KINDS: [CalendarKind, string][] = [['Class', 'Classes'], ['Study block', 'Study time'], ['Event', 'Events'], ['Appointment', 'Appointments']];

/** Sends what's on the Study Forge calendar to another one, whenever the student wants, not only after an import. */
export function CalendarSyncPage() {
  const google = allowsAccounts(useSchool().level);
  const [today] = useState(() => localNow().date);
  const [kinds, setKinds] = useState<CalendarKind[]>(['Class', 'Study block', 'Event', 'Appointment']);
  const [downloaded, setDownloaded] = useState(false);
  const { data: events, error } = useLive(listCalendarEvents);
  // What came from Google is already there, so it's never sent back.
  const ready = useMemo(() => (events ?? []).filter((event) => event.date >= today && !event.hidden && !event.completed && event.source !== 'google' && event.kind !== 'No classes')
    .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)), [events, today]);
  const chosen = ready.filter((event) => kinds.includes(event.kind));
  const rows = useMemo(() => chosen.map((event): NewClass => ({
    title: event.title, courseId: event.courseId, days: [weekdayOf(event.date)], startTime: event.startTime, endTime: event.endTime,
    location: event.location, dates: [event.date], meetingUrl: event.details?.meeting?.url || undefined,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  })), [ready, kinds]);
  return (
    <div className="page calendar-sync">
      <Link className="button quiet back-link" to="/calendar">Back to Calendar</Link>
      <h1>Sync to another calendar</h1>
      <p className="muted">Send your Study Forge calendar to the one on your phone or computer. Nothing is sent until you confirm.</p>
      {error && <p className="error" role="alert">Your calendar couldn’t be loaded. {error.message}</p>}
      {events && ready.length === 0 && <p className="notice">There’s nothing coming up to send yet. <Link to="/calendar/my-schedule">Add your classes</Link> or <Link to="/calendar/event/new">add to your calendar</Link> first.</p>}
      {ready.length > 0 && <>
        <section aria-labelledby="sync-what">
          <h2 id="sync-what">What to send</h2>
          <div className="day-picks" role="group" aria-labelledby="sync-what">
            {KINDS.filter(([kind]) => ready.some((event) => event.kind === kind)).map(([kind, label]) => <label key={kind} className="day-pick">
              <input type="checkbox" checked={kinds.includes(kind)} onChange={(event) => setKinds((current) => event.target.checked ? [...current, kind] : current.filter((entry) => entry !== kind))} />
              {label} ({ready.filter((event) => event.kind === kind).length})</label>)}
          </div>
          <p className="muted small" role="status">{chosen.length ? `${chosen.length} from ${formatDay(chosen[0].date, { month: 'short', day: 'numeric' })} to ${formatDay(chosen[chosen.length - 1].date, { month: 'short', day: 'numeric', year: 'numeric' })}. Homework and exam due dates stay in Study Forge.` : 'Choose at least one.'}</p>
        </section>
        {chosen.length > 0 && <>
          {google && <section aria-labelledby="sync-google"><h2 id="sync-google">Google Calendar</h2><GoogleScheduleExport key={kinds.join()} classes={rows} /></section>}
          <section aria-labelledby="sync-file">
            <h2 id="sync-file">Apple, Outlook or any other calendar</h2>
            <p className="muted">Download a calendar file, then open it with your calendar app.</p>
            <p><button className="button" type="button" onClick={() => { downloadScheduleCalendar(rows); setDownloaded(true); }}>Download calendar file (.ics)</button></p>
            {downloaded && <p role="status" className="muted small">Downloaded. Open the file to add it to your calendar.</p>}
          </section>
          <p className="muted small">This sends a copy as it is now. After you change something in Study Forge, come back and send it again. Anything Google already has from Study Forge isn’t added twice.</p>
        </>}
      </>}
      {google && <p className="muted">Want it the other way? <Link to="/calendar/google">Bring Google Calendar into Study Forge</Link>.</p>}
    </div>
  );
}
