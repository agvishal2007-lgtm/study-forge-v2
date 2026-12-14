import { useState } from 'react';
import { Link } from 'react-router-dom';
import { GPA_GRADES, projectGpa } from '../data/gpaCalculator';
import { listAllCourses } from '../data/store';
import { useLive } from '../data/useLive';

const row = (): { id: string; name: string; credits: string; grade: string } => ({ id: crypto.randomUUID(), name: '', credits: '', grade: '' });

export function GpaCalculatorPage() {
  const [rows, setRows] = useState(() => [row()]);
  const [term, setTerm] = useState('');
  const [includePrevious, setIncludePrevious] = useState(false);
  const [previous, setPrevious] = useState({ gpa: '', credits: '' });
  const { data: courses, error } = useLive(listAllCourses);
  const terms = [...new Set((courses ?? []).map((course) => course.term).filter(Boolean))].sort();
  const result = projectGpa(rows, includePrevious ? previous : undefined);
  const change = (id: string, next: Partial<ReturnType<typeof row>>) =>
    setRows((current) => current.map((entry) => entry.id === id ? { ...entry, ...next } : entry));
  return (
    <div className="page">
      <Link className="button quiet back-link" to="/courses/years">Back to School years</Link>
      <h1>GPA calculator</h1>
      <p className="muted">Estimate a credit-weighted GPA on Study Forge’s 4.0 scale. Use your school’s grade scale and policies when comparing with an official GPA.</p>
      {error && <p className="muted">Saved courses couldn’t be loaded. You can still enter grades and credits manually.</p>}
      {terms.length > 0 && <div className="inline-form">
        <label>Load courses from term<select value={term} onChange={(event) => setTerm(event.target.value)}>
          <option value="">Choose a term</option>
          {terms.map((name) => <option key={name}>{name}</option>)}
        </select></label>
        <button type="button" className="button" disabled={!term} onClick={() => {
          setRows((current) => {
            const priorIds = new Set(current.map((entry) => entry.id));
            const imported = (courses ?? []).filter((course) => course.term === term && !priorIds.has(course.id)).map((course) => ({
              id: course.id, name: course.name, credits: course.credits == null ? '' : String(course.credits),
              grade: GPA_GRADES.find((grade) => grade === course.finalGrade?.trim().toUpperCase()) ?? '',
            }));
            return [...current.filter((entry) => entry.name.trim() || entry.grade || entry.credits.trim()), ...imported];
          });
          setTerm('');
        }}>Add saved courses</button>
      </div>}
      <div className="planner-group">
        {rows.map((entry, index) => <fieldset className="schedule-row" key={entry.id}>
          <legend>Course {index + 1}</legend>
          <div className="form-row">
            <label>Course name<input value={entry.name} onChange={(event) => change(entry.id, { name: event.target.value })} /></label>
            <label>Credits<input type="number" min="0" step="any" value={entry.credits} onChange={(event) => change(entry.id, { credits: event.target.value })} /></label>
            <label>Letter grade<select value={entry.grade} onChange={(event) => change(entry.id, { grade: event.target.value })}>
              <option value="">Choose a grade</option>
              {GPA_GRADES.map((grade) => <option key={grade}>{grade}</option>)}
            </select></label>
          </div>
          {rows.length > 1 && <button type="button" className="text-button" onClick={() => setRows((current) => current.filter((part) => part.id !== entry.id))}>Remove course {index + 1}</button>}
        </fieldset>)}
        <div className="session-actions"><button type="button" className="button" onClick={() => setRows((current) => [...current, row()])}>Add course to estimate</button></div>
      </div>
      <label className="check-line gpa-existing"><input type="checkbox" checked={includePrevious} onChange={(event) => setIncludePrevious(event.target.checked)} /> <span>Include an existing GPA</span></label>
      {includePrevious && <div className="inline-form">
        <label>Existing GPA<input type="number" min="0" max="4" step="any" value={previous.gpa} onChange={(event) => setPrevious({ ...previous, gpa: event.target.value })} /></label>
        <label>Credits in existing GPA<input type="number" min="0" step="any" value={previous.credits} onChange={(event) => setPrevious({ ...previous, credits: event.target.value })} /></label>
        <p className="muted small">Add only courses that aren’t already included in those credits.</p>
      </div>}
      <div className="what-if" role="status">
        {'problem' in result ? <p>{result.problem}</p> : <>
          <p>{result.gpa === null ? 'Enter a letter grade and its credits to calculate your GPA.' : <>Estimated GPA <strong>{result.gpa.toFixed(2)}</strong> across {Number(result.credits.toFixed(2))} credits.</>}</p>
          {result.incomplete > 0 && <p className="muted small">{result.incomplete} {result.incomplete === 1 ? 'course needs' : 'courses need'} both a letter grade and credits above zero.</p>}
        </>}
      </div>
    </div>
  );
}
