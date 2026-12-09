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
