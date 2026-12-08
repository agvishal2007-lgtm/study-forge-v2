import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRubric, inspectDraft, scoreRange } from '../review.mjs';
test('keeps stated points and leaves unspecified points unset', () => {
  assert.deepEqual(readRubric(' 10 | Cites primary sources \n\nUses sound reasoning'), [
    { label: 'Cites primary sources', points: 10 }, { label: 'Uses sound reasoning', points: null },
  ]);
  for (const input of ['0 | Bad', '10001 | Bad', 'x | Bad', '4 | ', '   ']) {
    assert.throws(() => readRubric(input), input);
  }
});
test('grounds counts in text and gives concrete revision arithmetic', () => {
  const text = "Well-sourced ideas don't need filler.";
  assert.match(inspectDraft('8–11 words', text).next, /Add at least 3 words/);
  assert.match(inspectDraft('Maximum of 4 words', text).next, /Trim at least 1 word/);
  assert.match(inspectDraft('Minimum of 5 words', text).next, /Within/);
  assert.match(inspectDraft('11–8 words', text).evidence, /Needs your review/);
});
test('matches exact phrases, does not score context or claim to see a citation', () => {
  assert.match(inspectDraft('Include “trial judge”', 'The Trial Judge agreed.').evidence, /The Trial Judge agreed/);
  assert.match(inspectDraft('Include "trial judge"', 'The trial court agreed.').evidence, /No exact phrase/);
  assert.match(inspectDraft('Use citations effectively', 'Smith (2025)').evidence, /Needs your review/);
});
test('bounds self-score by missing points and refuses unknown or invalid weighting', () => {
  const rubric = readRubric('10 | Clear explanation\n20 | Correctness');
  assert.deepEqual(scoreRange(rubric, ['7', '']), {low:7,high:27,total:30,scored:1});
  assert.deepEqual(scoreRange(rubric, ['0', '14']), {low:14,high:14,total:30,scored:2});
  assert.equal(scoreRange(rubric, ['11', '']), null);
  assert.equal(scoreRange(readRubric('10 | Formal tone\nCorrectness'), ['7', '']), null);
});
