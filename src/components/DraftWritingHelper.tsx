import { useState } from 'react';
import { MAX_RUBRIC_DRAFT } from '../data/rubricDraftReview';
import { reviewDraftWriting, type DraftTipKind, type DraftWritingReport } from '../data/draftWritingHelper';

const kinds: Record<DraftTipKind, string> = { clarity: 'Clarity', support: 'Evidence and citations', structure: 'Structure' };

export function DraftWritingHelper({ draft }: { draft: string }) {
  const [report, setReport] = useState<DraftWritingReport | null>(null);
  const [filter, setFilter] = useState<DraftTipKind | 'all'>('all');
  return <section aria-labelledby="writing-helper-heading" className="rubric-review-results writing-helper">
    <h2 id="writing-helper-heading">Writing Helper</h2>
    <p>Get prompts about clarity, evidence, citations, and structure. No rubric needed. The helper reads only the text you pasted in this tab, and it never rewrites, uploads, or grades it.</p>
    <div className="row-actions">
      <button className="button" type="button" disabled={!draft.trim() || draft.length > MAX_RUBRIC_DRAFT}
        onClick={() => { setReport(reviewDraftWriting(draft)); setFilter('all'); }}>Get writing suggestions</button>
      {report && <button className="text-button" type="button" onClick={() => setReport(null)}>Clear suggestions</button>}
    </div>
    {report && <div data-testid="writing-helper-results">
      <p role="status">{report.tips.length ? `${report.tips.length} ${report.tips.length === 1 ? 'place' : 'places'} to review.` :
        'No suggestions from these checks. That does not mean the draft is ready to submit.'} {report.words.toLocaleString()} words in {report.paragraphs} {report.paragraphs === 1 ? 'paragraph' : 'paragraphs'}.</p>
      {report.tips.length > 0 && <>
        <p className="muted small">These are text-pattern suggestions, not a decision about your writing. Up to five per category. Check citations and other claims against the original sources.</p>
        <label>Show suggestions
          <select aria-label="Show suggestions" value={filter} onChange={event => setFilter(event.target.value as typeof filter)}>
            <option value="all">All suggestions</option>
            {(Object.entries(kinds) as [DraftTipKind, string][]).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
          </select>
        </label>
        <ul className="rubric-review-items">
          {report.tips.filter(tip => filter === 'all' || tip.kind === filter).map(tip => <li className="rubric-review-row" key={tip.start + ':' + tip.title}>
            <p className="muted small">{kinds[tip.kind]} · Paragraph {tip.paragraph}</p>
            <h3>{tip.title}</h3>
            <blockquote><q>{draft.slice(tip.start, Math.min(tip.end, tip.start + 240))}</q>{tip.end - tip.start > 240 && <span> (excerpt)</span>}</blockquote>
            <p>{tip.question}</p>
          </li>)}
        </ul>
        {filter !== 'all' && !report.tips.some(tip => tip.kind === filter) && <p>No suggestions in this category.</p>}
      </>}
    </div>}
  </section>;
}
