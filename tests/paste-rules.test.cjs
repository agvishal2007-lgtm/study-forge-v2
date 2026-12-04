// Importing many flashcards or practice questions from pasted text.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const rules = () => import('../src/data/pasteRules.ts');

test('cards come from the shapes students paste: dashes, tables, Q and A, tabs', async () => {
  const { parseCards } = await rules();
  assert.deepEqual(parseCards('**Assets** - what it owns\n2. Equity - Assets = Liabilities + Equity').items, [
    { front: 'Assets', back: 'what it owns' }, { front: 'Equity', back: 'Assets = Liabilities + Equity' },
  ]);
  assert.equal(parseCards('| Term | Definition |\n|---|---|\n| GDP | Total output |').items[0].front, 'GDP');
  assert.deepEqual(parseCards('Q: 2+2?\nA: 4\nQ: Capital of France?\nA: Paris').items.map((card) => card.back), ['4', 'Paris']);
  assert.equal(parseCards('mitosis\tcell division').items[0].back, 'cell division');
  assert.equal(parseCards('').items.length, 0);
});

test('questions keep their choices, answer, explanation, and an answer key at the end', async () => {
  const { parseQuestions } = await rules();
  const { items } = parseQuestions('1. What is GDP?\nA) A tax\nB) Total output\nAnswer: B\nExplanation: It measures output.\n\n2. Define opportunity cost.\nAnswer: The next best choice given up.');
  assert.equal(items.length, 2);
  assert.deepEqual(items[0].options, ['A tax', 'Total output']);
  assert.equal(items[0].correctOption, 1);
  assert.equal(items[0].explanation, 'It measures output.');
  assert.equal(items[1].modelAnswer, 'The next best choice given up.');
  const keyed = parseQuestions('1. Pick red\nA. red\nB. blue\n2. Pick blue\nA. red\nB. blue\n\nAnswer key: 1. A 2. B').items;
  assert.deepEqual(keyed.map((question) => question.correctOption), [0, 1]);
});

test('a question with no answer is left out and shown, never saved half-done', async () => {
  const { parseQuestions } = await rules();
  const { items, skipped } = parseQuestions('1. Which one?\nA) this\nB) that');
  assert.equal(items.length, 0);
  assert.equal(skipped.length, 1);
});
