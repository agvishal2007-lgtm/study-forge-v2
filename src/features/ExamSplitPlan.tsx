import { schoolWords } from '../data/schoolLevel';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { addDays } from '../data/calendarRules';
import { MIN_USEFUL_BLOCK, orderSplitExams, splitExamMinutes } from '../data/examSplitRules';
import { describeDue, groupOf, isDone, type localNow } from '../data/plannerRules';
import type { Course, PlannerItem } from '../data/types';

export function ExamSplitPlan({ items, courses, now }: { items: PlannerItem[]; courses: Course[]; now: ReturnType<typeof localNow> }) {
  const [minutes, setMinutes] = useState('60');
  const [windowDays, setWindowDays] = useState(7);
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const [includeQuizzes, setIncludeQuizzes] = useState(false);
  const candidates = items.filter((item) => (item.type === 'Exam' || (includeQuizzes && item.type === 'Quiz'))
    && !isDone(item) && !item.hiddenFromList && groupOf(item, now) !== 'overdue' && item.dueDate >= now.date && item.dueDate <= addDays(now.date, windowDays - 1));
  const valid = /^\d+$/.test(minutes) && Number(minutes) >= 1 && Number(minutes) <= 720;
  const ordered = orderSplitExams(candidates);
  const selected = candidates.filter((item) => choices[item.id] !== false);
  const blocks = valid ? splitExamMinutes(selected, Number(minutes)) : [];
  const canStudyAll = blocks.every((entry) => entry.minutes > 0);
  const short = blocks.some((entry) => entry.minutes < MIN_USEFUL_BLOCK);

  return (
    <details className="dash-card" data-testid="exam-split">
      <summary>Plan study time across exams</summary>
      <p className="dash-note">Pick assessments from Planner and enter the time you can study today, after breaks. This makes a suggested plan; it doesn’t edit your classes, deadlines, or Calendar.</p>
      <div className="form-row">
        <label>Available study minutes
          <input type="number" min={1} max={720} step={1} value={minutes} onChange={(event) => setMinutes(event.target.value)} />
        </label>
        <label>Show assessments
          <select value={windowDays} onChange={(event) => setWindowDays(Number(event.target.value))}>
            <option value={1}>Today</option><option value={7}>Next 7 days</option><option value={14}>Next 14 days</option><option value={30}>Next 30 days</option>
          </select>
        </label>
      </div>
      <label className="check-line"><input type="checkbox" checked={includeQuizzes} onChange={(event) => setIncludeQuizzes(event.target.checked)} /> Include quizzes</label>
      {ordered.length ? (
        <fieldset>
          <legend>Assessments to study for</legend>
          {ordered.map((item) => (
            <label className="check-line" key={item.id}>
              <input type="checkbox" checked={choices[item.id] !== false} onChange={(event) => setChoices({ ...choices, [item.id]: event.target.checked })} />
              <span>{item.title} <span className="muted small">· {courses.find((course) => course.id === item.courseId)?.name ?? `No ${schoolWords().course}`} · {describeDue(item, now)}</span></span>
            </label>
          ))}
        </fieldset>
      ) : <p className="muted">No dated assessments in this range. <Link to="/planner">Review your Planner</Link> or choose a wider range.</p>}
      {!valid && <p role="alert" className="error">Enter a whole number from 1 to 720 minutes.</p>}
      {ordered.length > 0 && !selected.length && <p className="muted">Select at least one assessment to make a plan.</p>}
      {blocks.length > 0 && (
        <div data-testid="exam-split-result">
          <p role="status"><strong>{Number(minutes)} minutes across {selected.length} {selected.length === 1 ? 'assessment' : 'assessments'}.</strong>{selected.length < candidates.length && ` ${candidates.length - selected.length} not selected.`}</p>
          {!canStudyAll ? <p className="notice">There isn’t enough time for every selected assessment. The ones without time stay listed below so you can decide what to defer.</p>
            : short && <p className="notice">Some blocks are under 10 minutes. Use them for a quick recall check, not a full review.</p>}
          <ul className="dash-rows">
            {blocks.map(({ exam, minutes: block }) => (
              <li className="dash-simple-row" key={exam.id}>
                <Link className="dash-what" to={`/planner/${exam.id}`}>{exam.title}</Link>
                <span className="dash-next">{block > 0 ? `${block} min` : 'No time allocated'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </details>
  );
}
