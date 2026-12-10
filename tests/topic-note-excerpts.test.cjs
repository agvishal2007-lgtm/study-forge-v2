const assert = require('node:assert/strict');
const { test } = require('node:test');

const helpers = import('../src/data/topicNotes.ts');
const n = (id, body, options = {}) => ({ id, title: id, courseId: 'science', body, ...options });
const notes = [
  n('lecture-one', 'A discussion about the **carbon cycle**.\nPhotosynthesis converts light energy.\nA discussion about the **carbon cycle**.'),
  n('lecture-two', 'Respiration releases carbon into the cycle.\nCarbon cycles differ in the short term.\nStudy source: https://invalid.example/'),
  n('not-selected', 'Carbon and the cycle are described here too.'),
  n('other-class', 'It is still a carbon cycle.', { courseId: 'other' }),
  n('marker', 'Carbon cycle section', { lectureMark: 'heading' }),
  n('blank', '   '),
  n('empty-mark', '- [ ] '),
];

test('relevant exact words come only from eligible explicitly selected notes in the course', async () => {
  const { topicNoteSources, findTopicExcerpts } = await helpers;
  assert.deepEqual(topicNoteSources(notes, 'science').map(row => row.id), ['lecture-one', 'lecture-two', 'not-selected']);
  const groups = findTopicExcerpts(notes, 'science', ['lecture-one', 'lecture-two', 'marker', 'other-class'], 'Carbon cycle');
  assert.deepEqual(groups.map(row => [row.source, ...row.excerpts.map(e => e.text)]), [
    ['/notes/lecture-one', 'A discussion about the carbon cycle.'],
    ['/notes/lecture-two', 'Respiration releases carbon into the cycle.'],
  ]);
  assert.deepEqual(findTopicExcerpts(notes, 'science', ['lecture-one'], 'oxygen'), []);
  assert.deepEqual(findTopicExcerpts(notes, 'science', [], 'Carbon cycle'), []);
});

test('only checked excerpts appear in the new note and retain self-contained, clickable source provenance', async () => {
  const { buildTopicNoteBody, findTopicExcerpts, isBuiltTopicNote, topicNoteSources, TOPIC_NOTES_INTRO } = await helpers;
  const preview = findTopicExcerpts(notes, 'science', ['lecture-one', 'lecture-two'], 'carbon cycle');
  assert.equal(buildTopicNoteBody(preview, []), '');
  assert.equal(buildTopicNoteBody(preview, [preview[1].excerpts[0].id]), [
    TOPIC_NOTES_INTRO, '## lecture-two', 'Study source: /notes/lecture-two', '- Respiration releases carbon into the cycle.',
  ].join('\n\n'));
  assert.deepEqual(topicNoteSources([n('generated', 'The carbon cycle differs by biome.', { noteKind: 'topic-excerpts' })], 'science'), []);
  assert.equal(isBuiltTopicNote({ noteKind: 'topic-excerpts' }), true);
  assert.equal(isBuiltTopicNote({}), false);
  assert.equal(notes[0].body, 'A discussion about the **carbon cycle**.\nPhotosynthesis converts light energy.\nA discussion about the **carbon cycle**.');
});

test('source and per-note excerpt limits prevent one huge note from flooding the preview', async () => {
  const { findTopicExcerpts, TOPIC_NOTE_SOURCE_LIMIT, TOPIC_NOTE_EXCERPT_LIMIT } = await helpers;
  const items = Array.from({ length: 18 }, (_, i) => n('note-' + i, 'A carbon cycle detail. '.repeat(3) + '\n' + Array.from({ length: 12 }, (_, j) => 'Carbon cycle section ' + j).join('\n')));
  const groups = findTopicExcerpts(items, 'science', items.map(row => row.id), 'carbon cycle');
  assert.equal(groups.length, TOPIC_NOTE_SOURCE_LIMIT);
  assert.ok(groups.every((group) => group.excerpts.length === TOPIC_NOTE_EXCERPT_LIMIT));
});

test('older browsers without a sentence segmenter still show complete matching sentences', async () => {
  const { findTopicExcerpts } = await helpers;
  const previous = Intl.Segmenter;
  try {
    Intl.Segmenter = undefined;
    const line = 'A sentence without the answer. '.repeat(25) + 'The carbon cycle returns matter to the oceans.';
    const result = findTopicExcerpts([n('long', line)], 'science', ['long'], 'carbon cycle');
    assert.deepEqual(result[0].excerpts.map((excerpt) => excerpt.text), ['The carbon cycle returns matter to the oceans.']);
  } finally {
    Intl.Segmenter = previous;
  }
});
