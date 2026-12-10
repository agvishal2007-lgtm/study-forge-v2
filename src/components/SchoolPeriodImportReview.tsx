import { useState } from 'react';
import { Link } from 'react-router-dom';
import { dayLabel, type Rotation } from '../data/schoolLevel';
import { schoolExplicitCode, schoolSubjectTitle } from '../data/courseImportIdentity';
import { saveSchoolPeriodImport } from '../data/schoolPeriodSave';
import type { SchoolPeriodImportRow } from '../data/schoolScheduleImport';
import { EMPTY_BOUNDS, validScheduleBounds, type ScheduleBounds } from '../data/scheduleBounds';
import { ScheduleDateFields } from './ScheduleDateFields';

export function SchoolPeriodImportReview({ input, rotation, initialBounds }: { input: SchoolPeriodImportRow[]; rotation?: Rotation | null; initialBounds?: ScheduleBounds }) {
  const [rows, setRows] = useState(input);
  const [bounds, setBounds] = useState(initialBounds ?? EMPTY_BOUNDS);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const selected = rows.filter(row => !excluded.includes(row.key));
  const schoolDay = rotation ? Array.from({length:rotation.length}, (_, i) => dayLabel(rotation,i)) : [];
  const update = (key: string, patch: Partial<SchoolPeriodImportRow>) => setRows(old => old.map(row => row.key === key ? {...row,...patch} : row));
  const save = async (mode: 'courses' | 'timetable') => {
    if (working) return;
    setWorking(true);
    setStatus('');
    setError('');
    try {
      const validated = selected.map(row => {
        if (row.isBreak) return row;
        const title = schoolSubjectTitle(row.title);
        const code = schoolExplicitCode(row.code);
        if (!title || (row.code.trim() && !code)) throw new Error(`Check the class name and optional course code for ${row.period}.`);
        return {...row,title,code};
      });
      if (mode === 'timetable' && (bounds.first || bounds.last) && !validScheduleBounds(bounds)) {
        throw new Error('Choose valid timetable dates in order.');
      }
      const result = await saveSchoolPeriodImport(validated, mode, schoolDay,
        mode === 'timetable' && validScheduleBounds(bounds) ? bounds : undefined);
      setStatus(`Saved ${result.matched} ${result.matched === 1 ? 'class' : 'classes'} (${result.added} new).${mode === 'timetable' ? ' The periods are in My Schedule.' : ' The timetable wasn’t changed.'}`);
    } catch (problem) { setError((problem as Error).message); }
    finally { setWorking(false); }
  };
  const needsDays = selected.some(row => row.rotationDay !== null && !rotation);
  const hasClasses = selected.some(row => !row.isBreak && Boolean(row.title.trim()));
  return <section className="dash-card" aria-labelledby="period-import-heading">
    <h2 id="period-import-heading">Review school periods and classes</h2>
    <p>Periods and class names can be saved without guessing bell times or dates. Lunch and breaks stay out of your class folders.</p>
    {needsDays && <p className="notice">This schedule uses rotating days. Set up the matching days in <Link to="/calendar/my-schedule">My Schedule</Link> before saving periods, or save only the class folders now.</p>}
    {rows.map(row => <fieldset className="schedule-row" key={row.key}>
      <legend>{row.period}{row.dayLabel ? ' · ' + row.dayLabel : ''}</legend>
      <label className="check-row"><input type="checkbox" disabled={working} checked={!excluded.includes(row.key)}
        onChange={event => setExcluded(old => event.target.checked ? old.filter(key => key !== row.key) : [...old,row.key])} />
        {row.isBreak ? 'Keep this break in the timetable' : `Include ${row.title || 'this class'}`}</label>
      {row.isBreak ? <p>{row.title} (not a class folder)</p> : <>
        <label>Class name<input value={row.title} onChange={event => update(row.key,{title:event.target.value})} disabled={working} /></label>
        <label>Course code (optional)<input value={row.code} onChange={event => update(row.key,{code:event.target.value})} disabled={working} /></label>
      </>}
      {row.startTime && <p>{row.startTime} to {row.endTime}</p>}
      {row.room && <p>Room in source: {row.room}</p>}
    </fieldset>)}
    <p className="muted small">Set the dates your timetable applies, if you know them. A new timetable without dates stays available in My Schedule but won’t appear on Today.</p>
    <ScheduleDateFields value={bounds} onChange={setBounds} />
    <div className="session-actions">
      <button type="button" className="button primary" disabled={working || !hasClasses || needsDays}
        onClick={() => void save('timetable')}>Save classes and timetable</button>
      <button type="button" className="button" disabled={working || !hasClasses}
        onClick={() => void save('courses')}>Save class folders only</button>
    </div>
    {status && <p role="status">{status} <Link to="/courses">Open classes</Link> · <Link to="/calendar/my-schedule">My Schedule</Link></p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
