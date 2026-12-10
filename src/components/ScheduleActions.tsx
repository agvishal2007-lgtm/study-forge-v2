import { Link } from 'react-router-dom';
import './ScheduleActions.css';

export function ScheduleActions({ canPrint = false }: { canPrint?: boolean }) {
  return <section className="dash-card schedule-actions" aria-label="Schedule actions">
    <p className="muted">Add classes from a picture, file, or pasted text, or enter them by hand. Review them before saving.</p>
    <div className="row-actions">
      <Link className="button primary" to="/schedule/add">Add class schedule</Link>
      <Link className="button" to="/schedule/links">Manage meeting links</Link>
      {canPrint && <button type="button" className="button" onClick={() => window.print()}>Print schedule</button>}
    </div>
  </section>;
}
