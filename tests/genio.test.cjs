// Genio-style notes: pin notes to exact moments of a lecture while it records and transcribes, without
// ever pausing either, then click a note to hear that moment again. Uses the test build, where the
// speech model is replaced by a stand-in that produces a passage every couple of seconds.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const PORT = 4225;
const URL_BASE = `http://localhost:${PORT}/`;
const ARGS = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'];
let server;
let context;
let page;
let work;
const pageErrors = [];

before(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'study-forge-genio-'));
  server = spawn('npx', ['vite', 'preview', '--outDir', 'dist-account', '--port', String(PORT), '--strictPort'], { cwd: path.join(__dirname, '..'), stdio: 'ignore', detached: true });
  for (let attempt = 0; attempt < 100; attempt++) {
    try { await fetch(URL_BASE); break; } catch { await new Promise((resolve) => setTimeout(resolve, 150)); }
  }
  context = await chromium.launchPersistentContext(path.join(work, 'profile'), { args: ARGS, viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', acceptDownloads: true });
  await returningStudent(context);
  await context.addInitScript(() => {
    window.__testLiveTranscript = [
      'Today we cover the cell cycle and why it matters.',
      'Mitosis has four phases starting with prophase.',
      'During metaphase the chromosomes line up in the middle.',
      'Anaphase pulls the sister chromatids apart.',
      'Telophase finishes the division into two nuclei.',
    ];
  });
  page = context.pages()[0] ?? (await context.newPage());
  page.setDefaultTimeout(20000);
  page.on('pageerror', (error) => pageErrors.push(`${error.message}${error.stack ? `\n${error.stack}` : ''}`));
  await page.goto(`${URL_BASE}#/record`);
});

after(async () => {
  await context?.close();
  try { process.kill(-server.pid); } catch { /* already stopped */ }
  fs.rmSync(work, { recursive: true, force: true });
});

const segments = () => page.locator('[data-testid=live-transcript] .transcript-segment');
const clock = async () => page.getByTestId('clock').textContent();

test('the timestamp rules', async () => {
  const { formatStamp, segmentAt, segmentForNote, momentOfSelection, exportMoments } = await import('../src/data/momentRules.ts');
  assert.equal(formatStamp(7000), '0:07');
  assert.equal(formatStamp(725000), '12:05');
  assert.equal(formatStamp(3729000), '1:02:09');
  const parts = [{ id: 'a', startMs: 0, endMs: 10000, text: 'first part here' }, { id: 'b', startMs: 10000, endMs: 20000, text: 'second part here' }];
  assert.equal(segmentAt(parts, 12000).id, 'b');
  assert.equal(segmentForNote({ atMs: 3000, segmentId: 'gone' }, parts).id, 'a', 'a remade transcript still finds the right passage by time');
  assert.equal(segmentForNote({ atMs: 3000, segmentId: 'b' }, parts).id, 'b');
  assert.equal(momentOfSelection(parts[1], parts[1].text, 'here'), 10000 + Math.round(10000 * (12 / 16)));
  const text = exportMoments('Bio', [{ id: 'n', atMs: 12000, quote: 'second part', body: 'Important', createdAt: 1, updatedAt: 1, title: '', courseId: null, topicId: null, materialId: 'm' }], parts, 'md');
  assert.match(text, /## 0:12\n> second part\nImportant/);
});

test('lecture sections use the next distinct heading and include only overlapping passages', async () => {
  const { lectureSections, inLectureSection, overlapsLectureSection, lectureSectionStudyText } = await import('../src/data/momentRules.ts');
  const heading = (id, atMs) => ({ id, atMs, lectureMark: 'heading', createdAt: 0, body: id });
  const sections = lectureSections([heading('last', 9000), heading('first', 2000), heading('same time', 2000)]);
  assert.deepEqual(sections.map(({ heading, startMs, endMs }) => [heading.id, startMs, endMs]), [
    ['first', 2000, 9000], ['same time', 2000, 9000], ['last', 9000, null],
  ]);
  assert.equal(inLectureSection(2000, sections[0]), true);
  assert.equal(inLectureSection(9000, sections[0]), false);
  assert.equal(inLectureSection(9000, sections[2]), true);
  assert.equal(overlapsLectureSection({ startMs: 0, endMs: 2000 }, sections[0]), false);
  assert.equal(overlapsLectureSection({ startMs: 0, endMs: 2200 }, sections[0]), true);
  assert.equal(overlapsLectureSection({ startMs: 9000, endMs: 9500 }, sections[0]), false);
  const notes = [heading('Title', 2000),
    { ...heading('inside', 2500), lectureMark: 'key', body: 'An explanation appears in this section.' },
    { ...heading('outside', 9000), lectureMark: 'key', body: 'Unrelated idea' }];
  assert.equal(lectureSectionStudyText(sections[0], notes, []).text, 'An explanation appears in this section.');
  assert.equal(lectureSectionStudyText(sections[0], notes, [
    { startMs: 0, endMs: 2500, text: 'Recorded passage.' },
    { startMs: 9000, endMs: 9100, text: 'Outside the section.' },
  ]).text, 'Recorded passage.');
});

test('notes pinned to transcript words while recording never pause the recording or the transcript', async () => {
  await page.getByLabel('Recording name').fill('Cell cycle lecture');
  assert.equal(await page.getByLabel(/Live transcript while it records/).isChecked(), true);
  await page.getByRole('button', { name: 'Start recording' }).click();
  await page.locator('[data-testid=live-status][data-status=listening]').waitFor();
  await segments().nth(1).waitFor();

  // Select words in the second passage and add a note about exactly them.
  await page.evaluate(() => {
    const span = document.querySelectorAll('[data-testid=live-transcript] .segment-text')[1];
    const range = document.createRange();
    const node = span.firstChild;
    const at = node.textContent.indexOf('prophase');
    range.setStart(node, at);
    range.setEnd(node, at + 'prophase'.length);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    span.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.getByTestId('picked-bar').getByRole('button', { name: 'Add note' }).click();
  const card = page.getByTestId('moment-note').first();
  await card.waitFor();
  assert.match(await card.locator('.moment-quote').innerText(), /^prophase$/);
  // Picking stopped the view from jumping, but the transcript itself keeps growing.
  await page.getByTestId('return-live').waitFor();
  const before = await segments().count();
  const clockBefore = await clock();
  const box = card.getByRole('textbox');
  await box.pressSequentially('Prophase: chromosomes condense and the spindle forms', { delay: 40 });
  await page.waitForFunction((count) => document.querySelectorAll('[data-testid=live-transcript] .transcript-segment').length > count, before);
  assert.notEqual(await clock(), clockBefore, 'the recording kept going');
  assert.equal(await box.inputValue(), 'Prophase: chromosomes condense and the spindle forms', 'new words never disturbed the note');
  assert.equal(await page.getByRole('button', { name: 'Stop and save' }).isVisible(), true);
  await page.getByTestId('return-live').click();
  await page.getByTestId('return-live').waitFor({ state: 'detached' });

  // A note on a moment, with no words chosen, and one from a passage's + Note.
  await page.waitForTimeout(1500);
  const count = (n) => page.waitForFunction((want) => document.querySelectorAll('[data-testid=lecture-notes] [data-testid=moment-note]').length === want, n);
  await page.getByTestId('note-now').click();
  await count(2);
  await page.getByTestId('moment-note').nth(1).getByRole('textbox').fill('Ask about checkpoints');
  await segments().first().getByRole('button', { name: /Add a note at/ }).click();
  await count(3);
  await page.getByTestId('moment-note').first().getByRole('textbox').fill('Intro: why the cell cycle matters');
  await page.waitForTimeout(800); // let the last typing save
  await page.getByRole('button', { name: 'Stop and save' }).click();
  await page.getByText(/Saved “Cell cycle lecture/).waitFor();
});

test('after the lecture, a note plays its moment and shows its passage, and a passage shows its note', async () => {
  await page.getByRole('link', { name: /Play it|Open it with your notes/ }).click();
  const review = page.getByTestId('recording-notes');
  await review.waitFor();
  const notes = review.getByTestId('moment-note');
  await notes.nth(2).waitFor();
  // In lecture order: the intro (first passage), prophase (second), then the later moment.
  const order = await notes.evaluateAll((items) => items.map((item) => item.querySelector('textarea').value));
  assert.deepEqual(order, ['Intro: why the cell cycle matters', 'Prophase: chromosomes condense and the spindle forms', 'Ask about checkpoints']);
  const prophase = notes.nth(1);
  const at = Number(await prophase.getAttribute('data-at'));
  await prophase.getByRole('button', { name: /Play from/ }).click();
  await page.waitForFunction((ms) => Math.abs(document.querySelector('[data-testid=audio-player]').currentTime * 1000 - ms) < 1500, at);
  assert.match(await review.locator('.transcript-segment[data-highlight=true]').innerText(), /prophase/);
  // Clicking an annotated passage shows its note.
  await review.locator('.transcript-segment[data-annotated=true]').first().locator('.segment-stamp').click();
  await review.locator('[data-testid=moment-note][data-active=true]').first().waitFor();
  // Notes can be added while reviewing too, and edited and deleted.
  await review.getByTestId('note-current').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=recording-notes] [data-testid=moment-note]').length === 4);
  const empty = await notes.evaluateAll((items) => items.findIndex((item) => item.querySelector('textarea').value === ''));
  const last = notes.nth(empty);
  await last.getByRole('button', { name: 'Delete note' }).click();
  await last.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=recording-notes] [data-testid=moment-note]').length === 3);
});

test('making the transcript again keeps every note at its moment', async () => {
  const review = page.getByTestId('recording-notes');
  const read = () => review.getByTestId('moment-note').evaluateAll((items) => items.map((item) => [item.dataset.at, item.querySelector('.moment-quote')?.textContent ?? '', item.querySelector('textarea').value]));
  const before = await read();
  await page.evaluate(() => { window.__testTranscript = 'A remade first sentence. A remade second sentence about prophase. A third one.'; });
  await page.getByRole('button', { name: 'Make it again' }).click();
  await review.locator('.transcript-segment', { hasText: 'A remade first sentence' }).waitFor();
  const after = await read();
  // Every note keeps its time and its words. Notes pinned to chosen words or a passage keep those
  // exact words; a note pinned only to a moment shows whatever the new transcript says there.
  assert.deepEqual(after.map(([at, , body]) => [at, body]), before.map(([at, , body]) => [at, body]), 'same times, same notes');
  assert.deepEqual(after.slice(0, 2).map(([, quote]) => quote), before.slice(0, 2).map(([, quote]) => quote), 'chosen words are kept as they were');
  assert.ok(await review.locator('.transcript-segment[data-annotated=true]').count() > 0, 'notes find their passages in the new transcript');
});

test('notes download with their timestamps and the words they were attached to', async () => {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download notes (.md)' }).click()]);
  const saved = path.join(work, file.suggestedFilename());
  await file.saveAs(saved);
  const text = fs.readFileSync(saved, 'utf8');
  assert.match(text, /^# Cell cycle lecture/);
  assert.match(text, /## \d+:\d\d\n> prophase\nProphase: chromosomes condense/);
  assert.match(text, /Ask about checkpoints/);
});

test('it works on a phone, with notes under the transcript', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${URL_BASE}#/record`);
  await page.getByRole('button', { name: 'Start recording' }).click();
  await segments().first().waitFor();
  const transcript = await page.getByTestId('live-transcript').boundingBox();
  const notes = await page.getByTestId('lecture-notes').boundingBox();
  assert.ok(notes.y > transcript.y);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false);
  await page.getByTestId('note-now').click();
  await page.getByTestId('moment-note').first().getByRole('textbox').fill('Phone note');
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'Stop and save' }).click();
  await page.getByText(/Saved “/).waitFor();
  await page.setViewportSize({ width: 1280, height: 900 });
});

test('an unfinished earlier heading and a new live note keep their own text and times on a phone', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  try {
    await page.goto(`${URL_BASE}#/record`);
    await page.getByLabel('Recording name').fill('Switching lecture notes');
    await page.getByRole('button', { name: 'Start recording' }).click();
    await page.getByTestId('live-transcript').locator('.transcript-segment').nth(1).waitFor();
    const notes = page.getByTestId('lecture-notes');
    await notes.getByRole('group', { name: 'Capture a lecture moment' }).getByRole('button', { name: 'Heading', exact: true }).click();
    const earlier = notes.locator('[data-mark="heading"]');
    const earlierBox = earlier.getByRole('textbox');
    await earlierBox.fill('Mitosis: ');
    await earlierBox.evaluate(box => { box.setSelectionRange(4, 4); });
    const firstTimestamp = Number(await earlier.getAttribute('data-at'));
    const clockBefore = await clock();

    await page.waitForFunction(previous => document.querySelector('[data-testid="clock"]').textContent !== previous, clockBefore);
    await earlier.getByRole('button', { name: 'New live note', exact: true }).click();
    const later = notes.getByTestId('moment-note').filter({ has: page.getByRole('button', { name: /^Back to note at/ }) });
    const laterBox = later.getByRole('textbox');
    await laterBox.waitFor();
    await page.waitForFunction(() => document.activeElement === document.querySelector('[data-testid="moment-note"]:not([data-mark]) textarea'));
    const secondTimestamp = Number(await later.getAttribute('data-at'));
    assert.ok(secondTimestamp > firstTimestamp);
    await laterBox.fill('Professor says checkpoints prevent errors');
    await later.getByRole('button', { name: /^Back to note at/ }).click();
    assert.equal(await earlierBox.evaluate(box => document.activeElement === box), true);
    assert.equal(await earlierBox.inputValue(), 'Mitosis: ');
    assert.equal(await earlierBox.evaluate(box => box.selectionStart), 4);
    await earlierBox.fill('Mitosis: stages of cell division');
    assert.equal(await laterBox.inputValue(), 'Professor says checkpoints prevent errors');
    assert.equal(Number(await earlier.getAttribute('data-at')), firstTimestamp);
    assert.equal(Number(await later.getAttribute('data-at')), secondTimestamp);
    await page.getByText('Recording: Switching lecture notes').waitFor();
    await page.getByRole('button', { name: 'Stop and save' }).click();
    await page.getByRole('link', { name: /Play it|Open it with your notes/ }).click();
    const saved = page.getByTestId('recording-notes').getByTestId('moment-note');
    await saved.nth(1).waitFor();
    assert.deepEqual(await saved.evaluateAll(items => items.map(item => [Number(item.dataset.at), item.querySelector('textarea').value])), [
      [firstTimestamp, 'Mitosis: stages of cell division'],
      [secondTimestamp, 'Professor says checkpoints prevent errors'],
    ]);
  } finally {
    const stop = page.getByRole('button', { name: 'Stop and save' });
    if (await stop.isVisible()) {
      await stop.click();
      await page.getByRole('button', { name: 'Start recording' }).waitFor();
    }
    await page.setViewportSize({ width: 1280, height: 900 });
  }
});

test('a recording without a transcript still takes notes at moments', async () => {
  await page.evaluate(() => { window.__testTranscriberBroken = true; });
  await page.goto(`${URL_BASE}#/record`);
  await page.getByLabel('Recording name').fill('No transcript lecture');
  await page.getByRole('button', { name: 'Start recording' }).click();
  await page.locator('[data-testid=live-status][data-status=unavailable]').waitFor();
  await page.waitForTimeout(1200);
  await page.getByTestId('note-now').click();
  await page.getByTestId('moment-note').first().getByRole('textbox').fill('Still noted');
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'Stop and save' }).click();
  await page.getByRole('link', { name: /Play it|Open it with your notes/ }).click();
  const review = page.getByTestId('recording-notes');
  await review.getByText('No timed transcript yet').waitFor();
  const saved = review.getByTestId('moment-note');
  assert.equal(await saved.count(), 1);
  assert.equal(await saved.getByRole('textbox').inputValue(), 'Still noted');
});

test('live headings, questions and review flags become a navigable outline and a separate review queue', async () => {
  await page.evaluate(() => { delete window.__testTranscriberBroken; });
  await page.goto(`${URL_BASE}#/record`);
  await page.getByLabel('Recording name').fill('Lecture capture workspace');
  await page.getByRole('button', { name: 'Start recording' }).click();
  const transcript = page.getByTestId('live-transcript');
  const notes = page.getByTestId('lecture-notes');
  const capture = notes.getByRole('group', { name: 'Capture a lecture moment' });
  await segments().nth(1).waitFor();
  await transcript.getByRole('searchbox', { name:'Find in transcript' }).fill('prophase');
  await transcript.getByText('1 of 1 passages').waitFor();
  await transcript.locator('[data-match="current"]').getByText(/starting with prophase/).waitFor();
  await transcript.getByTestId('return-live').click();
  await page.getByTestId('lecture-workspace').getByRole('button', { name: 'Focus on notes' }).click();
  await transcript.waitFor({ state:'hidden' });
  await page.getByText(/Recording: Lecture capture workspace/).waitFor();

  await capture.getByRole('button', { name:'Heading', exact:true }).click();
  const heading = notes.locator('[data-mark="heading"]');
  await heading.getByRole('textbox').fill('Stages of cell division');
  await notes.getByTestId('lecture-outline').getByRole('button', {name:/Stages of cell division/}).waitFor();
  await capture.getByRole('button', { name:'Question', exact:true }).click();
  await notes.locator('[data-mark="question"]').getByRole('textbox').fill('Why do the chromosomes line up?');
  await capture.getByRole('button', { name:'Review later', exact:true }).click();
  await notes.locator('[data-mark="review"]').getByRole('textbox').fill('Review the order of phases');
  await page.getByRole('button',{name:'Stop and save'}).click();
  await page.getByRole('link',{name:/Play it|Open it with your notes/}).click();
  const review = page.getByTestId('recording-notes');
  await review.getByTestId('lecture-outline').getByRole('button', {name:/Stages of cell division/}).waitFor();
  const fileUrl = page.url();
  const passage = review.locator('.transcript-segment').first();
  await passage.waitFor();
  const passageId = await passage.getAttribute('data-segment-id');
  const oldText = await passage.locator('.segment-text').innerText();
  await passage.getByRole('button', {name:/Correct passage at/}).click();
  await review.getByRole('textbox', {name:/Correct passage at/}).fill('The cell cycle begins here.');
  await review.getByRole('button', {name:'Save correction',exact:true}).click();
  await passage.getByText('The cell cycle begins here.',{exact:true}).waitFor();
  assert.equal(await passage.getAttribute('data-segment-id'), passageId);
  await passage.getByRole('button', {name:/Correct passage at/}).click();
  await review.getByText('Original machine transcription',{exact:true}).click();
  await review.locator('.transcript-correction').getByText(oldText,{exact:true}).waitFor();
  await review.getByRole('button',{name:'Cancel correction'}).click();
  await review.getByLabel('Playback speed').selectOption('1.25');
  await page.waitForFunction(() => document.querySelector('[data-testid=audio-player]')?.playbackRate === 1.25);
  await review.getByTestId('lecture-outline').getByRole('button', {name:/Stages of cell division/}).click();
  await review.getByLabel('Show lecture notes').selectOption('unreviewed');
  await review.getByText('2 notes, in lecture order').waitFor();
  const question = review.locator('[data-mark="question"]');
  assert.equal(await question.getByRole('textbox').inputValue(),'Why do the chromosomes line up?');
  await question.getByRole('link', {name:'Draft a follow-up task'}).click();
  await page.getByRole('link', {name:/Open recording at/}).waitFor();
  assert.equal(await page.getByLabel('Name', {exact:true}).inputValue(),'Follow up: Why do the chromosomes line up?');
  assert.equal(await page.getByLabel('Due date', {exact:true}).inputValue(),'');
  await page.goto(fileUrl);
  await review.getByLabel('Show lecture notes').selectOption('unreviewed');
  await question.getByRole('button', {name:'Mark reviewed',exact:true}).click();
  await question.waitFor({state:'hidden'});
  await page.reload();
  await review.getByLabel('Show lecture notes').selectOption('question');
  await question.getByText('Question · Reviewed',{exact:true}).waitFor();
  await passage.getByText('The cell cycle begins here.',{exact:true}).waitFor();
});

test('a saved heading lets you filter, play once and repeat a lecture section on a phone', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  try {
    await page.goto(`${URL_BASE}#/record`);
    await page.getByLabel('Recording name').fill('Section review test');
    await page.getByRole('button', { name: 'Start recording' }).click();
    const heading = page.getByRole('group', { name: 'Capture a lecture moment' }).getByRole('button', { name: 'Heading', exact: true });
    await heading.click();
    const cards = page.getByTestId('lecture-notes').locator('[data-mark="heading"]');
    const firstHeading = cards.first();
    await firstHeading.getByRole('textbox').fill('Cell division basics');
    await page.waitForTimeout(2200);
    await heading.click();
    const secondHeading = cards.nth(1);
    await secondHeading.getByRole('textbox').fill('Four phases');
    const start = Number(await firstHeading.getAttribute('data-at')) / 1000;
    const end = Number(await secondHeading.getAttribute('data-at')) / 1000;
    await page.waitForTimeout(2000);
    await page.getByRole('button', { name: 'Stop and save' }).click();
    await page.getByRole('link', { name: /Play it|Open it with your notes/ }).click();

    const saved = page.getByTestId('recording-notes');
    const player = page.getByTestId('audio-player');
    await player.waitFor();
    await page.waitForFunction(() => {
      const audio = document.querySelector('[data-testid="audio-player"]');
      return audio.readyState >= 2 && Number.isFinite(audio.duration) && !audio.seeking;
    });

    const selector = saved.getByLabel('Review lecture section');
    const firstOption = selector.locator('option').filter({ hasText: 'Cell division basics' });
    await selector.selectOption(await firstOption.getAttribute('value'));
    assert.equal(await saved.getByTestId('moment-note').count(), 1);
    assert.equal(await saved.getByTestId('moment-note').getByRole('textbox').inputValue(), 'Cell division basics');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
    await saved.getByRole('button', { name: 'Play section', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="audio-player"]').paused);
    await page.waitForFunction(time => {
      const audio = document.querySelector('[data-testid="audio-player"]');
      return audio.paused && Math.abs(audio.currentTime - time) < 0.15;
    }, end, { timeout: 8000 }).catch(async error => {
      const mediaState = await player.evaluate(audio => ({ currentTime: audio.currentTime, duration: audio.duration, paused: audio.paused, seeking: audio.seeking }));
      throw new Error(`Expected playback to stop near ${end}; got ${JSON.stringify(mediaState)}`, { cause: error });
    });

    await saved.getByRole('button', { name: 'Repeat section', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="audio-player"]').paused);
    // Let the real player cross the heading and rewind, not just a synthetic event.
    await page.waitForFunction(time => document.querySelector('[data-testid="audio-player"]').currentTime >= time, end - 0.55, { polling: 25 });
    await page.waitForFunction(time => {
      const audio = document.querySelector('[data-testid="audio-player"]');
      return !audio.paused && audio.currentTime <= time + 0.6;
    }, start);
    await saved.getByRole('button', { name: 'Stop repeating', exact: true }).click();
    await selector.selectOption('');
    assert.equal(await saved.getByTestId('moment-note').count(), 2);
    await page.waitForFunction(time => document.querySelector('[data-testid="audio-player"]').currentTime > time + 0.2, end);
    await selector.selectOption(await firstOption.getAttribute('value'));
    const sectionLesson = saved.getByTestId('study-audio-lecture');
    await sectionLesson.getByRole('button', { name: 'Preview audio lesson' }).click();
    await sectionLesson.getByLabel('Listening format').selectOption('podcast');
    await sectionLesson.getByText('Read the chapter script').click();
    const chapter = sectionLesson.getByTestId('audio-lesson-chapter');
    await chapter.getByText('Host:', {exact: true}).first().waitFor();
    assert.match(await chapter.locator('.transcript-body').innerText(), /cell cycle/);
    assert.doesNotMatch(await chapter.locator('.transcript-body').innerText(), /Telophase/);
    await chapter.getByText('Make two-voice podcast audio for offline listening').click();
    await chapter.getByRole('button', { name: 'Make podcast audio file' }).click();
    const download = chapter.getByRole('link', { name: 'Download podcast audio (.wav)' });
    await download.waitFor();
    const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);
    const wav = fs.readFileSync(await file.path());
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
    assert.equal(wav.toString('ascii', 8, 12), 'WAVE');

    await saved.getByRole('link', { name: 'Make study materials from this section' }).click();
    await page.getByRole('heading', { name: 'Make flashcards from this lecture section' }).waitFor();
    await page.getByText('Preview cards from this lecture section', { exact: true }).click();
    const source = await page.getByLabel('List of cards to import').inputValue();
    assert.match(source, /cell cycle/);
    assert.doesNotMatch(source, /Telophase/);
    await page.getByLabel('What do you want to make?').selectOption('notes');
    await page.getByRole('heading', { name: 'Make study notes from this lecture section' }).waitFor();
    await page.getByLabel('What do you want to make?').selectOption('quiz');
    await page.getByRole('heading', { name: 'Make a practice quiz from this lecture section' }).waitFor();

  } finally {
    await page.setViewportSize({ width: 1280, height: 900 });
  }
});

test('no uncaught errors happened during the whole run', () => {
  assert.deepEqual(pageErrors, []);
});
