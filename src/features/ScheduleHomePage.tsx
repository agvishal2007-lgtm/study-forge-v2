import { Link } from 'react-router-dom';
import { useSchool } from '../data/schoolLevel';

const guidance = {
  college: 'Add courses by meeting day, time, and location. Enter lectures, labs, and other meetings separately if they run at different times.',
  high: 'Add classes by weekday or rotating day. Use the printable timetable if your school runs on periods or blocks.',
  middle: 'Add classes by weekday, or build a period timetable from your school’s bell schedule.',
  elementary: 'Add subjects and specials by day, or build a daily routine with entries like reading, lunch, recess, and art.',
};

export function ScheduleHomePage() {
  const { level } = useSchool();
  return <div className="page schedule-home">
    <header className="page-head">
      <h1>Schedule</h1>
      <p className="muted">{guidance[level]}</p>
    </header>
    <section className="dash-card">
      <h2>Add classes to your schedule</h2>
      <p>Use a picture, file, or pasted text, or enter meetings by hand. You’ll review the dates before anything is saved.</p>
      <div className="row-actions"><Link className="button primary" to="/schedule/add">Add class schedule</Link></div>
    </section>
    <section className="dash-card">
      <h2>Online meeting links</h2>
      <p>Add a Zoom, Meet, Teams, or other link now or when your instructor shares it.</p>
      <div className="row-actions"><Link className="button" to="/schedule/links">Manage meeting links</Link></div>
    </section>
    <section className="dash-card">
      <h2>View or print your schedule</h2>
      <p>{level === 'college' ? 'See your saved class meetings for any week.' : 'See your saved timetable or set up your school day.'}</p>
      <div className="row-actions"><Link className="button" to="/calendar/my-schedule">My Schedule</Link></div>
    </section>
  </div>;
}
