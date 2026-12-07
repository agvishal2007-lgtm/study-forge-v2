import { useState } from 'react';
import { Link } from 'react-router-dom';
import { targetExamScore } from '../data/gradeRules';
import type { GradeCategory, PlannerItem } from '../data/types';

export function GradeCalculator({ categories, items }: { categories: GradeCategory[]; items: PlannerItem[] }) {
  const [examId, setExamId] = useState('');
  const [target, setTarget] = useState('90');
  const [other, setOther] = useState('85');
  const exams = items.filter((item) => item.type === 'Exam' && item.earnedPoints == null);
  const exam = exams.find((item) => item.id === examId) ?? exams[0];
  const hasOther = items.some((item) => item.id !== exam?.id && item.earnedPoints == null && (item.points ?? 0) > 0 && (!categories.length || categories.some((category) => category.id === item.categoryId && category.weight > 0)));
  const result = exam ? targetExamScore(categories, items, exam.id, target ? Number(target) : NaN, hasOther ? (other ? Number(other) : NaN) : 0) : null;

  return (
    <details className="bulk-paste" data-testid="grade-calculator">
      <summary>Grade calculator: What do I need on my exam?</summary>
      {!exam ? <p>Add an ungraded exam in <Link to="/planner">Planner</Link> to calculate the score you need.</p> : (
        <>
          <p className="muted small">
            Uses {categories.length ? 'your saved category weights and Planner points' : 'total Planner points. If your syllabus uses weighted categories, enter them in Grades before using this result'}.
            Include all graded work from your syllabus. This estimate assumes no dropped grades or curve.
          </p>
          <div className="inline-form">
            <label>Exam
              <select value={exam.id} onChange={(event) => setExamId(event.target.value)}>
                {exams.map((item) => <option key={item.id} value={item.id}>{item.title}{item.dueDate ? ` · ${item.dueDate}` : ''}</option>)}
              </select>
            </label>
            <label>Target course grade (%)
              <input type="number" inputMode="decimal" min="0" max="100" step="any" value={target} onChange={(event) => setTarget(event.target.value)} />
            </label>
            {hasOther && <label>Expected score on other ungraded work (%)
              <input type="number" inputMode="decimal" min="0" max="100" step="any" value={other} onChange={(event) => setOther(event.target.value)} />
            </label>}
          </div>
          <div role="status">
            {result && ('problem' in result
              ? <p>{result.problem} <Link to={`/planner?course=${exam.courseId ?? ''}`}>Open course Planner</Link></p>
              : result.required > 100
                ? <p>That target is out of reach with these inputs. A 100% on the exam would put you at about <strong>{result.maxGrade}%</strong>.</p>
                : <p>You need <strong>{result.required}%</strong> on this exam. It contributes about {result.finalShare}% of your course grade.</p>)}
          </div>
        </>
      )}
    </details>
  );
}
