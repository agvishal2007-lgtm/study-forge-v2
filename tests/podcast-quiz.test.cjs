const { test } = require('node:test');
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const mod = import(pathToFileURL(resolve(__dirname, '../src/data/podcastQuiz.ts')).href);

const water = { id: 'a', source: '## Water\nCondensation is the change of water vapor into liquid water. A water drop beads on a waxy leaf.' };

test('asks every question and answer pair in a passage', async () => {
  const { buildQuizQuestions } = await mod;
  const made = buildQuizQuestions([{ id: 'd', source: 'Q: One?\nA: First\n\nQ: Two?\nA: Second' }], 10);
  assert.deepEqual(made.map(item => item.answer), ['First', 'Second']);
});

test('asks questions built from the material, definitions first', async () => {
  const { buildQuizQuestions } = await mod;
  const [definition, blank] = buildQuizQuestions([water]);
  assert.equal(definition.prompt, 'What is Condensation?');
  assert.equal(definition.answer, 'the change of water vapor into liquid water');
  assert.ok(blank.blank && blank.prompt.includes('_____'));
  assert.ok(blank.passage.includes(blank.answer));
});

test('covers every source in a mixed episode and uses saved question pairs', async () => {
  const { buildQuizQuestions } = await mod;
  const cards = { id: 'b', source: 'Q: What organelle makes ATP?\nA: The mitochondria' };
  assert.deepEqual(buildQuizQuestions([water, cards], 2).map(item => item.id[0]), ['a', 'b']);
  assert.deepEqual(buildQuizQuestions([{ id: 'c', source: 'Hi.' }]), []);
});

test('reports which key words were said', async () => {
  const { buildQuizQuestions, gradeQuizAnswer } = await mod;
  const [definition] = buildQuizQuestions([water]);
  assert.equal(gradeQuizAnswer(definition, 'water vapor changing into a liquid').result, 'got');
  assert.equal(gradeQuizAnswer(definition, 'something with vapor').result, 'partly');
  assert.equal(gradeQuizAnswer(definition, '').result, 'missed');
});

test('only whole short phrases are voice commands', async () => {
  const { quizCommand } = await mod;
  assert.equal(quizCommand('Next.'), 'next');
  assert.equal(quizCommand('I don’t know'), 'skip');
  assert.equal(quizCommand('the next stage is evaporation'), null);
});
