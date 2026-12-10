import type { ScheduleBounds } from '../data/scheduleBounds';

export function ScheduleDateFields({ value, onChange }: {
  value: ScheduleBounds; onChange: (next: ScheduleBounds) => void;
}) {
  return <div className="form-row schedule-dates">
    <label>Timetable first date<input type="date" value={value.first} onChange={event => onChange({ ...value, first: event.target.value })} /></label>
    <label>Timetable last date<input type="date" value={value.last} onChange={event => onChange({ ...value, last: event.target.value })} /></label>
  </div>;
}
