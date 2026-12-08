import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatDate } from '../data/format';
import { retryDate, type RetryDelay } from '../data/practiceRetryRules';
import { schedulePracticeRetries } from '../data/practiceRetries';
import { scopedPath } from '../data/courseScope';

export function PracticeRetrySchedule({ questionIds, courseId }: { questionIds: readonly string[]; courseId: string }) {
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  if (questionIds.length === 0) return null;
  const schedule = async (delay: RetryDelay) => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setFailure('');
    setNotice('');
    const date = formatDate(retryDate(Date.now(), delay));
    try {
      const count = await schedulePracticeRetries(questionIds, delay);
      setNotice(count ? `${count} ${count === 1 ? 'question' : 'questions'} scheduled for ${date}.` : 'These questions are no longer available to retry.');
    } catch {
      setFailure('The retries were not scheduled. Try again.');
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };
  return (
    <details>
      <summary>Schedule a retry</summary>
      <p className="muted">Save the missed and partly right questions to retry later in Practice.</p>
      <div className="session-actions">
        <button type="button" className="button" disabled={saving} onClick={() => void schedule(1)}>Tomorrow</button>
        <button type="button" className="button" disabled={saving} onClick={() => void schedule(3)}>In 3 days</button>
      </div>
      {notice && <p role="status">{notice} <Link to={scopedPath('/practice', courseId)}>Open Practice</Link></p>}
      {failure && <p className="error" role="alert">{failure}</p>}
    </details>
  );
}
