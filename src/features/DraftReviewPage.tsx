import { useState } from 'react';
import { Link } from 'react-router-dom';
import { reviewDraft } from '../data/draftReview';

const STUDY_FIXTURES = import.meta.env.VITE_STUDY_FIXTURES === '1' || import.meta.env.VITE_ACCOUNT_BACKEND === 'test';
const example = 'In today’s world, public transit plays a crucial role. Studies show that better service changes how people travel. This shows that schedules matter.';

export function DraftReviewPage() {
  const [draft, setDraft] = useState('');
  const [review, setReview] = useState<ReturnType<typeof reviewDraft> | null>(null);

  return (
    <div className="page">
      <p><Link to="/notes">Back to Notes</Link></p>
      <h1>Draft Review</h1>
      <p className="muted">Find passages you can make more specific and better supported. Your draft stays in this tab and is cleared when you leave. These checks can’t determine who wrote it or whether AI was used.</p>
      <form onSubmit={(event) => { event.preventDefault(); setReview(reviewDraft(draft)); }}>
        <label>Paste your draft
          <textarea rows={9} maxLength={50000} value={draft} onChange={(event) => { setDraft(event.target.value); setReview(null); }} />
        </label>
        <div className="session-actions">
          <button className="button primary" disabled={!draft.trim()}>Review draft</button>
          {STUDY_FIXTURES && <button className="button quiet" type="button" disabled={Boolean(draft.trim())} onClick={() => { setDraft(example); setReview(reviewDraft(example)); }}>Load a sample</button>}
          {draft && <button className="button quiet" type="button" onClick={() => { setDraft(''); setReview(null); }}>Clear draft</button>}
        </div>
      </form>
      {review && (
        <section className="planner-group draft-review" aria-labelledby="draft-suggestions">
          <h2 id="draft-suggestions">Revision suggestions</h2>
          <p role="status">{review.length ? `${review.length} ${review.length === 1 ? 'passage' : 'passages'} to review.` : 'No matches for these checks. Reread your draft against the assignment and check that each main claim has evidence.'}</p>
          {STUDY_FIXTURES && draft === example && (
            <details className="bulk-paste">
              <summary>See a sample revision</summary>
              <p>In a class survey, 12 of 20 students said they avoided the bus because service ended before their evening shifts. Longer service hours would address the problem those students reported.</p>
              <p className="muted small">This example uses fictional survey data. In your draft, use your own evidence and explain what it supports.</p>
            </details>
          )}
          <ol className="planner-list">
            {review.map(({ excerpt, title, tip }, index) => (
              <li className="planner-row" key={index}>
                <div className="planner-main">
                  <strong>{title}</strong>
                  <q>{excerpt}</q>
                  <span>{tip}</span>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
