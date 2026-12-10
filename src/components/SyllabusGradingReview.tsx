import { useState } from 'react';
import { appendSyllabusGradeWeights, listGradeCategories } from '../data/grades';
import { gradeWeightKey, type SyllabusGradeWeight } from '../data/syllabusGrading';
import { useLive } from '../data/useLive';

export function SyllabusGradingReview({ courseId, rows, conflict, busy }: {
  courseId: string; rows: SyllabusGradeWeight[]; conflict: boolean; busy: boolean;
}) {
  const [draft, setDraft] = useState(() => rows.map(row => ({ ...row, value: String(row.weight), picked: true })));
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const { data: existing, error } = useLive(() => listGradeCategories(courseId), [courseId]);
  const names = new Set((existing ?? []).map(row => gradeWeightKey(row.name)));
  const selected = draft.filter(row => row.picked && !names.has(gradeWeightKey(row.name)));
  const weights = selected.map(row => ({ name: row.name.trim(), weight: Number(row.value) }));
  const invalid = weights.some(row => !row.name || !Number.isFinite(row.weight) || row.weight <= 0 || row.weight > 100)
    || new Set(weights.map(row => gradeWeightKey(row.name))).size !== weights.length;
  const total = [...(existing ?? []), ...weights].reduce((sum, row) => sum + row.weight, 0);
  const totalText = Number.isFinite(total) ? Math.round(total * 100) / 100 : '—';

  async function save() {
    if (!existing || invalid || !weights.length || saving || busy) return;
    setSaving(true);
    setFailure('');
    try {
      const count = await appendSyllabusGradeWeights(courseId, weights);
      setNotice(`Added ${count} grading ${count === 1 ? 'category' : 'categories'}. Existing grades and categories were not changed.`);
    } catch (problem) {
      setFailure((problem as Error).message);
    } finally { setSaving(false); }
  }

  return <details className="bulk-preview" open data-testid="syllabus-grading-review">
    <summary>Review grading weights found in the syllabus</summary>
    <p className="muted small">Check or edit the suggested categories before adding them to the course’s Grades. Nothing is saved automatically.</p>
    {conflict && <p className="notice">Some category names had conflicting weights. Those categories weren’t suggested.</p>}
    {error && <p className="error" role="alert">Existing grading categories could not be checked.</p>}
    {draft.map((row, index) => {
      const present = names.has(gradeWeightKey(row.name));
      const change = (update: Partial<typeof row>) => {
        setNotice('');
        setFailure('');
        setDraft(current => current.map((item, i) => i === index ? { ...item, ...update } : item));
      };
      return <fieldset className="repeat-box" key={index} disabled={busy || saving || Boolean(notice)}>
        <legend>Grading category {index + 1}</legend>
        <p className="muted small">From syllabus: {row.evidence}</p>
        <label className="check-row"><input type="checkbox" checked={row.picked && !present} disabled={present} onChange={event => change({ picked: event.target.checked })} /> Add {row.name || 'this category'}</label>
        {present && <p className="muted small">Already in this course. The saved weight stays unchanged.</p>}
        <div className="form-row">
          <label>Category name<input maxLength={75} value={row.name} onChange={event => change({ name: event.target.value })} /></label>
          <label>Weight (%)<input type="number" inputMode="decimal" min=".01" max="100" step="0.01" value={row.value} onChange={event => change({ value: event.target.value })} /></label>
        </div>
      </fieldset>;
    })}
    {weights.length > 0 && <p role="status">Total after adding: {totalText}%. {total > 100.0001
      ? 'Reduce the selection so the total does not exceed 100%.' : total < 99.9999 ? 'The breakdown is incomplete. Add missing categories later if needed.' : ''}</p>}
    {failure && <p className="error" role="alert">{failure}</p>}
    {notice && <p className="success-note" role="status">{notice}</p>}
    {draft.length > 0 && <button className="button" type="button" disabled={!existing || Boolean(error) || busy || saving || !!notice || !weights.length || invalid || total > 100.0001}
      onClick={() => void save()}>Save grading categories</button>}
  </details>;
}
