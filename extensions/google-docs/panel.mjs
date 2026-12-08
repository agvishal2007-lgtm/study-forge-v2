import { readRubric, inspectDraft, scoreRange } from './review.mjs';
import { setupDocsPanel } from './docs-panel.mjs';

const $ = id => document.getElementById(id);
const rubric = $('rubric'), draft = $('draft'), status = $('status'), list = $('criteria'), score = $('score'), results = $('results');
const node = (kind, text) => Object.assign(document.createElement(kind), { textContent: text });
function invalidate() {
  results.hidden = true;
  list.replaceChildren();
  score.textContent = '';
  status.textContent = '';
}
const docs = setupDocsPanel((text, details) => {
  draft.value = text;
  invalidate();
  if (text.trim() && details?.readFromDocs && $('auto-review').checked && rubric.value.trim()) runReview();
});
rubric.addEventListener('input', invalidate);
draft.addEventListener('input', () => { docs?.clearSource(); invalidate(); });
$('clear').addEventListener('click', () => {
  docs?.disconnect();
  rubric.value = draft.value = '';
  invalidate();
  rubric.focus();
});
$('sample').addEventListener('click', () => {
  if ((rubric.value || draft.value) && !window.confirm('Replace the text in this preview with a sample? This does not edit Google Docs.')) return;
  docs?.disconnect();
  rubric.value = '10 | 40–60 words\n5 | Include “urban canopy”\n10 | Explain why the evidence supports the argument.';
  draft.value = 'Urban canopy cools sidewalks. My evidence comes from a comparison of shaded and unshaded blocks on the same afternoon.';
  invalidate();
  rubric.focus();
});
$('review').addEventListener('submit', event => { event.preventDefault(); runReview(); });
function runReview() {
  invalidate();
  if (!draft.value.trim()) {
    status.textContent = 'Add a draft snapshot to review.';
    return;
  }
  let rows;
  try { rows = readRubric(rubric.value); } catch (error) { status.textContent = error.message; return; }
  const values = rows.map(() => '');
  function refreshScore() {
    const range = scoreRange(rows, values);
    if (!range) {
      score.textContent = 'No estimate. Every criterion needs stated points, and any points entered must be within its maximum.';
    } else if (!range.scored) {
      score.textContent = 'No estimate yet. Enter your own rubric points after checking the evidence.';
    } else {
      score.textContent = range.low === range.high
        ? `Your rubric estimate: ${range.low}/${range.total} points. This is your self-assessment, not an instructor grade.`
        : `Your rubric estimate: ${range.low}–${range.high} out of ${range.total} points. The range includes unscored criteria and is not an instructor grade.`;
    }
  }
  rows.forEach((row, i) => {
    const entry = document.createElement('li');
    const check = inspectDraft(row.label, draft.value);
    entry.append(node('strong', row.label), node('p', check.evidence), node('p', check.next));
    if (row.points !== null) {
      const input = document.createElement('input');
      const label = node('label', `Your points out of ${row.points}`);
      input.type = 'number';
      input.min = '0';
      input.max = String(row.points);
      input.step = 'any';
      input.id = `points-${i}`;
      label.htmlFor = input.id;
      input.addEventListener('input', () => { values[i] = input.validity.badInput ? 'invalid' : input.value; refreshScore(); });
      entry.append(label, input);
    }
    list.append(entry);
  });
  results.hidden = false;
  refreshScore();
  status.textContent = `Reviewed ${rows.length} ${rows.length === 1 ? 'criterion' : 'criteria'}. Results reflect this snapshot, not live typing.`;
}
