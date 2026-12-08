const assert = require('node:assert/strict');
const { test } = require('node:test');
const rules = () => import('../src/data/readingMaterials.ts');
const numbered = (count, make) => Array.from({ length: count }, (_, index) => make(index));

test('detailed study notes reach the end of a long source, preserving sections and literal wording', async () => {
  const { draftStudyNote, DETAILED_NOTE_MAX, writeStudyNote } = await rules();
  const paragraphs = numbered(130, index => `This reading explains the named example number ${index} and its documented result.`);
  const source = [
    '# Opening concept', ...paragraphs.slice(0, 50), '# Middle concept', ...paragraphs.slice(50, 100), '# Final concept', ...paragraphs.slice(100),
  ].join('\n');
  const result = draftStudyNote(source, { depth: 'detailed' });
  assert.equal(result.items.length, DETAILED_NOTE_MAX);
  assert.deepEqual(result.items.map(row => row.heading).filter(Boolean), ['Opening concept', 'Middle concept', 'Final concept']);
  assert.ok(result.items.every(row => paragraphs.includes(row.text)), 'only words from the actual source');
  assert.ok(result.items.some(row => /number 12[4-9]/.test(row.text)), 'later sections receive space');
  assert.match(result.skipped.join(' '), /does not include every detail/);
  assert.match(writeStudyNote(result.items, '/files/whole-lecture'), /^Reading source: \/files\/whole-lecture\n## Study excerpts/);
});

test('notes addendum leaves out strong overlaps without hiding changed quantities, negation, or new content', async () => {
  const { draftStudyNote } = await rules();
  const exact = 'The term equilibrium means supply and demand balance at a single price.';
  const overlapping = 'A subsidy can reduce the cost of producing electricity for households.';
  const notSame = 'A subsidy cannot reduce the cost of producing electricity for households.';
  const amounts = 'During the experiment, the control group received 15 milligrams each day.';
  const newTopic = 'A price ceiling can result in a shortage when it is below equilibrium.';
  const existingNotes = [
    exact,
    'The subsidy can reduce cost of producing electricity for households.',
    'During the experiment, the control group received 10 milligrams each day.',
  ].join('\n');
  const draft = draftStudyNote([exact, overlapping, notSame, amounts, newTopic].join('\n'), { depth: 'detailed', existingNotes });
  assert.deepEqual(draft.items.map(row => row.text), [notSame, amounts, newTopic]);
  assert.match(draft.skipped.join(' '), /2 excerpts overlap closely/);
  const same = draftStudyNote(exact, { depth: 'detailed', existingNotes });
  assert.equal(same.items.length, 0, 'does not make up additions when the source is already covered');
});

test('an optional focus favors matching excerpts without dropping an entire section or inventing an answer', async () => {
  const { draftStudyNote } = await rules();
  const focused = 'The new inflation framework connects price expectations to household decisions.';
  const before = numbered(88, index => `This reading lists example ${index} for a classroom exercise on market structures.`);
  const source = ['# Overview', ...before, focused, '# Closing exercise', 'Reflect on the diagram provided with the paper.'].join('\n');
  const common = draftStudyNote(source, { depth: 'compact' });
  assert.ok(!common.items.some(row => row.text === focused), 'quick outline keeps its prior short limit');
  const scoped = draftStudyNote(source, { depth: 'compact', focus: 'inflation' });
  assert.ok(scoped.items.some(row => row.text === focused));
  assert.ok(scoped.items.some(row => row.heading === 'Closing exercise'));
  assert.equal(scoped.items.length, 24);
});

test('detailed drafts report the text limit and keep a readable fragment from unpunctuated recording text', async () => {
  const { draftStudyNote, STUDY_NOTE_MAX_CHARS } = await rules();
  const raw = 'This lecture passage is deliberately unpunctuated and describes a long concept '.repeat(2200) + 'This ending is past the supported limit.';
  assert.ok(raw.length > STUDY_NOTE_MAX_CHARS);
  const draft = draftStudyNote(raw, { depth: 'detailed' });
  assert.ok(draft.items.length > 0 && draft.items.every(row => raw.includes(row.text) && row.text.length <= 600));
  assert.ok(!draft.items.some(row => row.text.includes('past the supported limit')));
  assert.match(draft.skipped.join(' '), /120,000 characters/);
});
