import { useState } from 'react';
import { MAX_RUBRIC_DRAFT } from '../data/rubricDraftReview';
import { reviewDraftWriting, type DraftTipKind, type DraftWritingReport } from '../data/draftWritingHelper';

const kinds: Record<DraftTipKind, string> = {
  punctuation: 'Punctuation', grammar: 'Grammar', flow: 'Sentence flow', repetition: 'Repetition',
  clarity: 'Clarity', support: 'Evidence and citations', structure: 'Structure',
};

export function DraftWritingHelper({ draft, onLocate }: { draft: string; onLocate: (start: number, end: number) => void }) {
  const [report, setReport] = useState<DraftWritingReport | null>(null);
  const [filter, setFilter] = useState<DraftTipKind | 'all'>('all');
  return <section aria-labelledby="writing-helper-heading" className="rubric-review-results writing-helper">
    <h2 id="writing-helper-heading">Writing Helper</h2>
    <p>Get prompts about punctuation, grammar, sentence flow, repetition, clarity, evidence, and structure. No rubric needed. The helper reads only the text you pasted in this tab, and it never rewrites, uploads, or grades it.</p>
    <div className="row-actions">
      <button className="button" type="button" disabled={!draft.trim() || draft.length > MAX_RUBRIC_DRAFT}
        onClick={() => { setReport(reviewDraftWriting(draft)); setFilter('all'); }}>Get writing suggestions</button>
      {report && <button className="text-button" type="button" onClick={() => setReport(null)}>Clear suggestions</button>}
    </div>
    {report && <div data-testid="writing-helper-results">
      <p role="status">{report.tips.length ? `${report.tips.length} ${report.tips.length === 1 ? 'place' : 'places'} to review.` :
        'No suggestions from these checks. That does not mean the draft is ready to submit.'} {report.words.toLocaleString()} words in {report.paragraphs} {report.paragraphs === 1 ? 'paragraph' : 'paragraphs'}.</p>
      {report.tips.length > 0 && <>
        <p className="muted small">These suggestions check common patterns in English. Keep deliberate style choices and check suggestions against what you meant. Up to five per category. Check citations and other claims against the original sources.</p>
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
            {tip.compare && <p className="muted small">Later passage</p>}
            <blockquote><q>{draft.slice(tip.start, Math.min(tip.end, tip.start + 240))}</q>{tip.end - tip.start > 240 && <span> (excerpt)</span>}</blockquote>
            {tip.compare && <>
              <p className="muted small">Earlier passage</p>
              <blockquote><q>{draft.slice(tip.compare.start, Math.min(tip.compare.end, tip.compare.start + 240))}</q>{tip.compare.end - tip.compare.start > 240 && <span> (excerpt)</span>}</blockquote>
            </>}
            <p>{tip.question}</p>
            {tip.example && <p className="muted small"><strong>Example:</strong> {tip.example}</p>}
            <div className="row-actions">
              <button type="button" className="button" onClick={() => onLocate(tip.start, tip.end)}>Show in pasted draft</button>
              {tip.compare && <button type="button" className="button" onClick={() => {
                if (tip.compare) onLocate(tip.compare.start, tip.compare.end);
              }}>Show earlier passage</button>}
            </div>
          </li>)}
        </ul>
        {filter !== 'all' && !report.tips.some(tip => tip.kind === filter) && <p>No suggestions in this category.</p>}
      </>}
    </div>}
  </section>;
}
