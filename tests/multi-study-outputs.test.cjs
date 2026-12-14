const assert = require('node:assert/strict');
const { test } = require('node:test');

const data = import('../src/data/multiStudyOutputs.ts');

const note = { id: 'n1', title: 'Written notes', sourcePath: '/notes/n1',
  body: 'Plants convert sunlight and carbon dioxide into carbohydrates. Chlorophyll absorbs light in the thylakoids.' };
const video = { id: 'video1', title: 'A recorded demonstration', sourcePath: '/files/video1?transcript=show',
  body: 'Petri dishes allow bacterial colonies to develop on nutrient media. The sterilization procedure reduces contamination.' };
const slides = { id: 's1', title: 'Slides', sourcePath: '/files/s1',
  body: 'Under compression, the particles are pushed into smaller volumes. Expansion can reduce the temperature of an ideal gas.' };
const big = { id: 'long', title: 'Lengthy reading', sourcePath: '/files/long', body: Array.from({ length: 35 }, (_, i) =>
  `Unit ${i} uses a controlled environment to observe changes in temperature.`).join('\n') };

test('all supported outputs combine files and notes without mixing questions or losing origin', async () => {
  const { buildMultiStudyDraft } = await data;
  for (const mode of ['notes', 'summary', 'cards', 'quiz', 'exam']) {
    const draft = buildMultiStudyDraft([note, video, slides], mode);
    assert.deepEqual(draft.missing, []);
    assert.deepEqual(draft.rows.slice(0, 3).map(entry => entry.source.id), ['n1', 'video1', 's1']);
    for (const row of draft.rows) {
      assert.equal(row.output, mode);
      assert.ok(row.label && [note, video, slides].find(source => source.id === row.source.id).sourcePath === row.source.sourcePath);
      const answer = row.item.back ?? row.item.modelAnswer ?? row.item.text;
      assert.ok(row.source.body.includes(answer), mode + ' answers remain in their own source');
    }
  }
});

test('a long reading cannot crowd out a small note and unreadable inputs are explained', async () => {
  const { buildMultiStudyDraft } = await data;
  const corrupted = { ...slides, sourcePath: 'javascript:alert(1)' };
  const blank = { ...video, body: '   ' };
  const draft = buildMultiStudyDraft([big, note, corrupted, blank], 'cards');
  assert.deepEqual(draft.rows.slice(0, 2).map(row => row.source.id), ['long', 'n1']);
  assert.equal(draft.rows.length, 24);
  assert.match(draft.missing.join('\n'), /Slides: the original source link could not be verified/);
  assert.match(draft.missing.join('\n'), /recorded demonstration: no readable source text/);
});

test('a combined study note or summary groups excerpts with direct safe source links', async () => {
  const { buildMultiStudyDraft, multiStudyNoteBody } = await data;
  for (const mode of ['notes', 'summary']) {
    const body = multiStudyNoteBody(buildMultiStudyDraft([note, video], mode));
    assert.match(body, /## Written notes\n\nStudy source: \/notes\/n1\n\n- Plants convert/);
    assert.match(body, /## A recorded demonstration\n\nStudy source: \/files\/video1\?transcript=show\n\n- Petri dishes/);
    assert.equal(body.split('Study source: ').length - 1, 2);
  }
});

test('explicitly pasted text without a public link stays usable without borrowing another origin', async () => {
  const { buildMultiStudyDraft, multiStudyNoteBody } = await data;
  const pasted = { ...slides, id: 'paste:1', title: 'Pasted text', sourcePath: '' };
  for (const mode of ['notes', 'summary', 'cards', 'quiz', 'exam']) {
    const draft = buildMultiStudyDraft([note, pasted], mode);
    assert.deepEqual(draft.missing, []);
    assert.equal(draft.rows[1].source.sourcePath, '');
    assert.equal(draft.rows[1].source.title, 'Pasted text');
    if (mode === 'notes' || mode === 'summary') {
      const body = multiStudyNoteBody(draft);
      assert.match(body, /Pasted text \(no original link provided\)/);
      assert.equal(body.split('Study source: ').length - 1, 1);
    }
  }
});

test('explicit glossary entries test the concept and retain its exact definition', async () => {
  const { buildMultiStudyDraft } = await data;
  const glossary = { ...note, body: [
    'Estuary: A coastal area where river water mixes with ocean water.',
    'Tide pool: A rocky pool that retains seawater after the tide goes out.',
    'Reminder: A quiz on chapters three through four is scheduled for Friday.',
    '10:30 AM',
    'Water movement redistributes sediment along the coastline.',
  ].join('\n') };
  const draft = buildMultiStudyDraft([glossary], 'cards');
  assert.deepEqual(draft.rows.slice(0, 2).map(row => row.item), [
    {front:'Estuary', back:'A coastal area where river water mixes with ocean water.'},
    {front:'Tide pool', back:'A rocky pool that retains seawater after the tide goes out.'},
  ]);
  assert.equal(draft.rows.length, 3);
  assert.match(draft.rows[2].item.front, /_____/);
  assert.equal(draft.rows[0].source.sourcePath, '/notes/n1');
});

test('short definitions become cards, and everyday words are never the one hidden', async () => {
  const { buildMultiStudyDraft } = await data;
  const cards = body => buildMultiStudyDraft([{ ...note, body }], 'cards').rows.map(row => row.item);
  assert.deepEqual(cards('Osmosis\n- Water moves across a semipermeable membrane\n  - Isotonic: balanced\n  - **Hypertonic:** cell shrinks'), [
    { front: 'Water moves across a semipermeable _____', back: 'membrane' },
    { front: 'Isotonic', back: 'balanced' },
    { front: 'Hypertonic', back: 'cell shrinks' },
  ]);
  assert.deepEqual(cards('The cell membrane is a phospholipid bilayer that controls what enters and leaves the cell.'), [
    { front: 'The cell membrane is a phospholipid _____ that controls what enters and leaves the cell.', back: 'bilayer' },
  ]);
  // Everyday labels are not terms to study.
  assert.deepEqual(cards('Exam: Friday\nRoom: 204B hall\nHomework: pages 4 to 9'), []);
});

test('a glossary list keeps definitions that do not start with an article', async () => {
  const { buildMultiStudyDraft } = await data;
  const glossary = { ...note, body: [
    'Encoding: Turning information into a form the brain can store.',
    'Retrieval – getting stored information back out of memory.',
    '- Working memory: Holding a few items in mind for a short time.',
    '',
    'Chunking: grouping items together helps people remember longer lists.',
    'The serial position effect means we remember the first and last items best.',
  ].join('\n') };
  const draft = buildMultiStudyDraft([glossary], 'cards');
  assert.deepEqual(draft.rows.slice(0, 3).map(row => row.item), [
    {front:'Encoding', back:'Turning information into a form the brain can store.'},
    {front:'Retrieval', back:'getting stored information back out of memory.'},
    {front:'Working memory', back:'Holding a few items in mind for a short time.'},
  ]);
  // A lone "Term: meaning" line is a card too; a plain sentence becomes a fill-in-the-blank card.
  assert.equal(draft.rows.length, 5);
  assert.deepEqual(draft.rows[3].item, {front:'Chunking', back:'grouping items together helps people remember longer lists.'});
  assert.match(draft.rows[4].item.front, /_____/);
});
