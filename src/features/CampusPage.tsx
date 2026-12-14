import { Link, Navigate } from 'react-router-dom';
import { DirectionsLink } from '../components/DirectionsLink';
import { listCalendarEvents } from '../data/calendar';
import { saveCampus, useCampus } from '../data/campusDirections';
import { localNow } from '../data/plannerRules';
import { useSchool, useSchoolWords } from '../data/schoolLevel';
import { buildingOf } from '../data/studyPlanRules';
import { useLive } from '../data/useLive';

/**
 * For a college student who's new to campus: the way to each class building, at whichever college
 * they enter. Only for college, since a K–12 school's classes are rooms inside one building.
 */
export function CampusPage() {
  const { level, collegeLabel } = useSchool();
  const words = useSchoolWords();
  const campus = useCampus();
  const { data: events, error } = useLive(listCalendarEvents);
  if (level !== 'college') return <Navigate to="/calendar" replace />;
  const today = localNow().date;
  // One line for each class and building, however many times it meets.
  const places = new Map<string, { title: string; place: string }>();
  for (const event of events ?? []) {
    if (event.kind !== 'Class' || event.hidden || event.date < today || !buildingOf(event.location)) continue;
    const key = `${event.title}|${buildingOf(event.location)}`.toLowerCase();
    if (!places.has(key)) places.set(key, { title: event.title, place: event.location });
  }
  const rows = [...places.values()].sort((a, b) => a.title.localeCompare(b.title));
  const ready = campus.on && Boolean(campus.school.trim());
  return (
    <div className="page campus-page">
      <Link className="button quiet back-link" to="/calendar">Back to Calendar</Link>
      <h1>New to campus?</h1>
      <p className="muted">Get walking directions to your class buildings. Turn this off once you know your way.</p>
      <section className="dash-card" aria-labelledby="campus-setup">
        <h2 id="campus-setup">Your {collegeLabel}</h2>
        <label className="campus-school">Name of your {collegeLabel}
          <input value={campus.school} maxLength={120} autoComplete="organization" placeholder="Type its full name" onChange={(event) => saveCampus({ ...campus, school: event.target.value })} /></label>
        <label className="check"><input type="checkbox" checked={campus.on} onChange={(event) => saveCampus({ ...campus, on: event.target.checked })} />
          <span>Show directions to my {words.courses === 'classes' ? 'classes' : 'class buildings'}</span></label>
        {campus.on && !ready && <p className="notice" role="status">Enter your {collegeLabel} above so directions go to the right campus.</p>}
      </section>
      {error && <p className="error" role="alert">Your classes couldn’t be loaded. {error.message}</p>}
      {ready && events && <section aria-labelledby="campus-places">
        <h2 id="campus-places">Your buildings</h2>
        {rows.length ? <ul className="plain-list campus-places">{rows.map((row) => <li key={row.title + row.place} className="dash-card">
          <div><strong>{row.title}</strong><p className="muted small">{row.place}</p></div>
          <DirectionsLink place={row.place} title={row.title} />
        </li>)}</ul> : <p className="muted">No coming classes have a building saved yet. <Link to="/calendar/my-schedule">Open My Schedule</Link> to add one.</p>}
        <p className="muted small">Directions opens Google Maps and walks you there from where you are. Google only sees the building and your {collegeLabel} when you tap it. You’ll also see it on each class in your calendar and on time-to-leave reminders.</p>
      </section>}
    </div>
  );
}
