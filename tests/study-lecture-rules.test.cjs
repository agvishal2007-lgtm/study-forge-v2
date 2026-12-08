const { test } = require('node:test');
const assert = require('node:assert/strict');
const rules = () => import('../src/data/studyLecture.ts');

test('builds an ordered lesson from full source passages, not a five-sentence recap', async () => {
  const { buildStudyLecture } = await rules();
  const source = [
    '## Definitions',
    'Liquidity refers to a business’s ability to pay short-term bills.',
    'The original notes distinguish liquidity from profitability. A company may make sales on credit and still be waiting for cash. Check the timing when reading this section.',
    '## Steps',
    'First record the purchase in the journal. Next post it to the ledger. Finally compare the total debits and credits.',
    'This additional paragraph and its details stay in the same section.',
    '## Compare',
    'A cash receipt changes cash, whereas a credit sale changes an amount still owed.',
  ].join('\n\n');
  const lesson = buildStudyLecture(source);
  assert.deepEqual(lesson.chapters.map((chapter) => chapter.title), ['Definitions', 'Steps', 'Compare']);
  assert.equal(lesson.chapters.map((chapter) => chapter.source).join(''), source);
  assert.equal(lesson.includedLength, source.length);
  assert.equal(lesson.truncated, false);
  assert.match(lesson.chapters[0].guideQuestion, /key term/);
  assert.match(lesson.chapters[1].guideQuestion, /order/);
  assert.match(lesson.chapters[2].guideQuestion, /compared/);
  assert.match(lesson.script, /company may make sales on credit and still be waiting for cash/);
  assert.match(lesson.script, /This additional paragraph and its details stay in the same section/);
  assert.ok(lesson.chapters.every((chapter) => chapter.practicePrompt.startsWith('Pause.')));
});

test('retains real worked examples while refusing to invent one', async () => {
  const { buildStudyLecture } = await rules();
  const example = 'For example, when a student pays $20 cash for a book, their cash balance goes down by $20.';
  const source = 'Chapter 1: Cash transactions\r\nCash is recorded when received or paid.\r\n' + example +
    '\r\n\r\nChapter 2: An unanswered question\r\nWhat if a transaction is refunded in a later period?';
  const lesson = buildStudyLecture(source);
  assert.deepEqual(lesson.chapters[0].examples, [example]);
  assert.deepEqual(lesson.chapters[1].examples, []);
  assert.equal(lesson.chapters[0].source, source.slice(0, lesson.chapters[0].sourceEnd));
  assert.match(lesson.chapters[0].practicePrompt, /Retell the example/);
  assert.doesNotMatch(lesson.script, /Chapter 1: Chapter 1/);
  assert.doesNotMatch(lesson.script, /Chapter 2: Chapter 2/);
});

test('handles unheaded transcripts in order, keeping offsets and fitting the existing voice worker', async () => {
  const { buildStudyLecture } = await rules();
  const source = Array.from({length: 52}, (_, i) =>
    `Passage ${i + 1}. This is a longer spoken explanation with several ideas to work through. The whole example needs to be understood before moving to a different subject. Here is another statement that must stay with the original wording.`
  ).join('\n\n');
  const lesson = buildStudyLecture(source);
  assert.ok(lesson.chapters.length > 4);
  assert.equal(lesson.chapters.map((chapter) => chapter.source).join(''), source);
  assert.ok(lesson.chapters.every((chapter) => chapter.script.length <= 3000));
  assert.ok(lesson.chapters.every((chapter) => source.slice(chapter.sourceStart, chapter.sourceEnd) === chapter.source));
  assert.equal(lesson.truncated, false);
});

test('says when content did not fit and identifies exactly where the remaining source starts', async () => {
  const { buildStudyLecture } = await rules();
  const source = Array.from({length: 80}, (_, i) => `## Section ${i + 1}\n${'A continuous source passage with punctuation. '.repeat(14)}`).join('\n\n');
  const lesson = buildStudyLecture(source);
  assert.equal(lesson.chapters.length, 24);
  assert.equal(lesson.truncated, true);
  assert.ok(lesson.includedLength > 10_000);
  assert.match(source.slice(lesson.includedLength), /^## Section 25\b/);
  assert.equal(lesson.chapters.map((chapter) => chapter.source).join(''), source.slice(0, lesson.includedLength));
  assert.match(lesson.notice, /remaining material/);
  assert.match(lesson.script, /does not cover the entire source/);
  assert.doesNotMatch(lesson.script, /Section 80/);
});

test('does not produce a lecture from an empty or formatting-only input', async () => {
  const { buildStudyLecture } = await rules();
  for (const source of ['', '  \r\n\n', '-\n###\n* * *']) {
    const lesson = buildStudyLecture(source);
    assert.deepEqual(lesson.chapters, []);
    assert.equal(lesson.script, '');
    assert.equal(lesson.truncated, false);
    assert.match(lesson.notice, /No readable text/);
  }
});

test('keeps an example heading and its contiguous worked paragraph as an exact excerpt', async () => {
  const { buildStudyLecture } = await rules();
  const example = '## Worked example\r\n\r\nWe divide 20 by 4 and get 5.';
  const source = example + '\r\n\r\n## New section\r\nThis is an instructional paragraph.';
  const lesson = buildStudyLecture(source);
  assert.deepEqual(lesson.chapters[0].examples, [example]);
  assert.match(lesson.chapters[0].script, /divide 20 by 4 and get 5/);
  assert.deepEqual(lesson.chapters[1].examples, []);
});

test('podcast questions only find verbatim nearby source text and cite its original offsets', async () => {
  const { buildStudyLecture } = await rules();
  const { findPodcastExcerpts } = await import('../src/data/podcastQuestions.ts');
  const source = [
    '## Water',
    'Capillary action transports water through narrow spaces.',
    'Thermal energy. It moves from warmer to cooler matter.',
    '## Energy',
    'Heat is thermal energy moving from one place to another.',
    '## Unsupported queries',
    'Do not confuse unrelated statements.',
  ].join('\n');
  const { chapters } = buildStudyLecture(source);
  const energy = findPodcastExcerpts(chapters, 'What is thermal energy?', 1);
  assert.equal(energy[0].chapter, 1, 'active chapter is preferred');
  assert.ok(energy.every(hit => source.slice(hit.sourceStart, hit.sourceEnd) === hit.text));
  const pair = findPodcastExcerpts(chapters, 'Does thermal energy move through cooler matter?', 0);
  assert.deepEqual(pair, [], 'unmatched content words do not return unrelated text');
  assert.equal(findPodcastExcerpts(chapters, 'thermal warmer matter?', 0)[0].text,
    'Thermal energy. It moves from warmer to cooler matter.');
  assert.deepEqual(findPodcastExcerpts(chapters, 'What does it mean?', 0), []);
  assert.deepEqual(findPodcastExcerpts(chapters, 'Unsupported queries', 0), [], 'heading labels are not answers');
  assert.equal(findPodcastExcerpts(chapters, 'How does capillary action transport water?', 0)[0].text,
    'Capillary action transports water through narrow spaces.');
  assert.deepEqual(findPodcastExcerpts(chapters, 'capillary meteorite', 0), []);
});
