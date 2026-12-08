const assert = require('node:assert/strict');
const { test } = require('node:test');
const rules = import('../src/data/lectureSlides.ts');

test('a slide marker only accepts a safe local document id and finite one-based page', async () => {
  const { validLectureSlide, lectureSlideLink } = await rules;
  const valid = { materialId: 'deck_123-abc', page: 5 };
  assert.equal(validLectureSlide(valid), true);
  assert.equal(lectureSlideLink(valid), '/files/deck_123-abc?page=5');
  for (const value of [null, [], {}, { ...valid, materialId: '../other' }, { ...valid, materialId: 'https://test.test/' },
    { ...valid, page: '5' }, { ...valid, page: 0 }, { ...valid, page: 1.4 }, { ...valid, page: Infinity }]) {
    assert.equal(validLectureSlide(value), false);
  }
});

test('the timeline orders explicit marks and follows both forward and backward seeks', async () => {
  const { slideMarkers, lectureSlideAt } = await rules;
  const mark = (id, atMs, createdAt, page) => ({ id, atMs, createdAt, lectureSlide: { materialId: 'deck_a', page } });
  const notes = [
    mark('last', 20_000, 5, 2),
    mark('first', 2000, 1, 1),
    { id: 'regular-note', atMs: 4000, createdAt: 2 },
    mark('skip-to-four', 10_000, 3, 4),
    mark('revisit-three', 10_000, 4, 3),
    mark('invalid', NaN, 6, 2),
    mark('invalid-page', 12_000, 7, -1),
  ];
  const ordered = slideMarkers(notes);
  assert.deepEqual(ordered.map(note => note.id), ['first', 'skip-to-four', 'revisit-three', 'last']);
  assert.equal(lectureSlideAt(ordered, 1999), null);
  assert.equal(lectureSlideAt(ordered, 2000)?.lectureSlide.page, 1);
  assert.equal(lectureSlideAt(ordered, 10_000)?.lectureSlide.page, 3);
  assert.equal(lectureSlideAt(ordered, 40_000)?.lectureSlide.page, 2);
  assert.equal(lectureSlideAt(ordered, 9999)?.lectureSlide.page, 1);
  assert.equal(lectureSlideAt(ordered, Infinity), null);
});
