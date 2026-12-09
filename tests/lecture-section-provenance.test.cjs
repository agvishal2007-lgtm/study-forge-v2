const { revealCourseForm } = require('./workspace-navigation.cjs');
const { spawn } = require('node:child_process');
const path = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const port = 4395;
const origin = `http://localhost:${port}/`;

test('saved lecture sources only accept literal scoped application routes', async () => {
  const { lectureSectionSource, savedLectureSectionSource, savedStudySource, studySource, recordingSourceTime } = await import('../src/data/readingCards.ts');
  const expected = '/files/lecture_1?atMs=5234&section=heading-3';
  assert.equal(lectureSectionSource('lecture_1', 'heading-3', 5234), expected);
  assert.equal(savedLectureSectionSource(expected), expected);
  assert.equal(studySource(expected), expected);
  assert.equal(savedLectureSectionSource('/files/a?atMs=0&section=b'), '/files/a?atMs=0&section=b');
  assert.equal(savedStudySource('/files/local-file'), '/files/local-file');
  assert.equal(savedStudySource('/notes/local-note'), '/notes/local-note');
  assert.equal(studySource('https://example.org/reading?q=private'), 'https://example.org/reading');
  for (const invalid of [
    '/files/a?atMs=-1&section=b', '/files/a?atMs=1e3&section=b', '/files/a?atMs=1.1&section=b',
    '/files/a?atMs=999999999&section=b', '/files/a?atMs=1&section=../notes/b',
    '/files/a?atMs=1&section=%62', '/files/a?atMs=1&section=b&secret=1', '/files/a?atMs=1&section=b&section=c',
    '/files/a?atMs=1&atMs=2&section=b', '/files/a?atMs=1&section=b#fragment', '/files/a?atMs=1&section=b\n',
    '/files/a?section=b&atMs=1', '//private.host/a?atMs=1&section=b',
  ]) assert.equal(savedLectureSectionSource(invalid), '', invalid);
  for (const invalid of ['5\n', -1, Infinity, true, {}, null, '1e3', '5.2']) assert.equal(recordingSourceTime(invalid), null);
  assert.equal(lectureSectionSource('a\n', 'b', 1), '');
  assert.equal(lectureSectionSource('a', 'b\n', 1), '');
});

function audioFixture() {
  const rate = 8000;
  const bytes = rate * 15 * 2;
  const wav = Buffer.alloc(44 + bytes);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + bytes, 4);
  wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(bytes, 40);
  return wav;
}

async function fixtureRecords(page, { materialId, courseId, deleting = false }) {
  await page.evaluate(async ({ id, course, deleting }) => {
    const db = await new Promise((resolve, reject) => {
      const opening = indexedDB.open('study-forge');
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['notes', 'materials'], 'readwrite');
      const notes = tx.objectStore('notes');
      if (deleting) notes.delete('target-section');
      else {
        const files = tx.objectStore('materials');
        const request = files.get(id);
        request.onsuccess = () => files.put({ ...request.result, courseId: course });
        const add = (label, text, atMs) => notes.put({
          id: label, body: text, atMs, lectureMark: 'heading', title: '', materialId: id,
          courseId: course, topicId: null, createdAt: 1, updatedAt: 1,
        });
        add('earlier-section', 'Earlier introduction', 0);
        add('target-section', 'Inside the mitochondria', 5000);
        add('later-section', 'Later review', 10000);
      }
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, { id: materialId, course: courseId, deleting });
}

test('notes, flashcards, quizzes and completed tests reopen the precise saved section', async () => {
  const workspace = path.join(__dirname, '..');
  const server = spawn('npx', ['vite', 'preview', '--outDir', process.env.LECTURE_SOURCE_TEST_DIR ?? 'dist-account', '--port', String(port), '--strictPort'], { cwd: workspace, detached: true, stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 80; i++) {
      try { if ((await fetch(origin)).ok) break; } catch { /* starting */ }
      await new Promise(resolve => setTimeout(resolve, 120));
    }
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await returningStudent(context);
    await context.addInitScript(() => {
      window.__testTranscript = 'Earlier unrelated material describes membrane diffusion. The targeted mitochondria support controlled cellular respiration. Later unrelated material describes cell division.';
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(origin + '#/courses');
    await revealCourseForm(page);
    await page.getByLabel('Course name').fill('Biology Lab');
    await page.getByRole('button', { name: 'Create course', exact: true }).click();
    await page.getByRole('heading', { name: 'Biology Lab', exact: true }).waitFor();
    const courseId = new URL(page.url()).hash.split('/').at(-1);
    await page.goto(origin + '#/library');
    await page.getByTestId('file-input').setInputFiles({ name: 'Cells workshop.wav', mimeType: 'audio/wav', buffer: audioFixture() });
    await page.getByRole('link', { name: 'Cells workshop.wav', exact: true }).click();
    await page.getByTestId('audio-player').waitFor();
    const materialId = new URL(page.url()).hash.split('/').at(-1);
    await fixtureRecords(page, { materialId, courseId });
    await page.reload();
    await page.getByTestId('make-transcript').click();
    await page.getByTestId('transcript-text').waitFor();
    const wholeLecture = page.getByTestId('transcript-panel').getByTestId('study-audio-lecture');
    await wholeLecture.getByRole('button', { name: 'Preview audio lesson' }).click();
    await wholeLecture.getByLabel('Listening format').selectOption('podcast');
    await wholeLecture.getByText('Ask a question before making audio', { exact: true }).click();
    await wholeLecture.getByRole('textbox', { name: 'Your question' }).fill('What supports cellular respiration?');
    await wholeLecture.getByRole('button', { name: 'Ask Study Forge' }).click();
    const wholeCitation = wholeLecture.getByRole('link', { name: /^Open recording at 0:05 \(passage start/u });
    await wholeCitation.waitFor();
    const wholeCitationHref = await wholeCitation.getAttribute('href');
    assert.ok(wholeCitationHref.startsWith(origin + `#/files/${materialId}?atMs=5000&cite=`), wholeCitationHref);
    const [wholeSourceTab] = await Promise.all([context.waitForEvent('page'), wholeCitation.click()]);
    await wholeSourceTab.waitForFunction(() => Math.abs(document.querySelector('[data-testid=audio-player]')?.currentTime - 5) < .1);
    await wholeSourceTab.getByTestId('transcript-text').locator('mark').filter({ hasText: 'The targeted mitochondria support controlled cellular respiration.' }).waitFor();
    assert.equal(await wholeSourceTab.getByTestId('audio-player').evaluate(el => el.paused), true);
    await wholeSourceTab.close();
    const review = page.getByTestId('recording-notes');
    const picker = review.getByTestId('lecture-section-review').locator('select');
    await picker.selectOption('target-section');

    const sourcePath = `#/files/${materialId}?atMs=5000&section=target-section`;
    const lecture = review.getByTestId('study-audio-lecture');
    await lecture.getByRole('button', { name: 'Preview audio lesson' }).click();
    await lecture.getByLabel('Listening format').selectOption('podcast');
    await lecture.getByText('Ask a question before making audio', { exact: true }).click();
    await lecture.getByRole('textbox', { name: 'Your question' }).fill('What supports cellular respiration?');
    await lecture.getByRole('button', { name: 'Ask Study Forge' }).click();
    const citation = lecture.getByRole('link', { name: /^Open recording at 0:05 \(passage start/u });
    await citation.waitFor();
    const citationHref = await citation.getAttribute('href');
    assert.ok(citationHref.startsWith(origin + sourcePath + '&cite='), citationHref);
    assert.doesNotMatch(citationHref, /mitochondria|respiration/u, 'the URL must not carry transcript words');
    const [sourceTab] = await Promise.all([context.waitForEvent('page'), citation.click()]);
    await sourceTab.waitForFunction(() => Math.abs(document.querySelector('[data-testid=audio-player]')?.currentTime - 5) < .1);
    assert.equal(await sourceTab.getByTestId('audio-player').evaluate(el => el.paused), true);
    await sourceTab.locator('mark').filter({ hasText: 'The targeted mitochondria support controlled cellular respiration.' }).waitFor();
    await sourceTab.getByTestId('lecture-section-review').locator('select').selectOption('earlier-section');
    assert.equal(await sourceTab.locator('mark').count(), 0, 'the original section citation cannot move to a different section');
    await sourceTab.close();
    await lecture.getByRole('textbox', { name: 'Your question' }).waitFor();
    const importPath = await review.getByRole('link', { name: 'Make study materials from this section', exact: true }).getAttribute('href');
    let savedNotePath;
    async function returnToSection() {
      const link = page.getByRole('link', { name: 'Open source lecture section', exact: true }).first();
      await link.waitFor();
      assert.equal(await link.getAttribute('href'), sourcePath);
      await link.click();
      await page.waitForFunction(() => Math.abs(document.querySelector('[data-testid=audio-player]')?.currentTime - 5) < .1);
      assert.equal(await picker.inputValue(), 'target-section');
      assert.equal(await page.getByTestId('audio-player').evaluate(el => el.paused), true, 'opening the source must not autoplay');
    }

    for (const output of ['notes', 'cards', 'quiz', 'exam']) {
      await page.goto(origin + importPath + '&output=' + output);
      const editor = page.getByTestId('outline-import');
      await editor.locator('summary').click();
      const source = await editor.locator('textarea').inputValue();
      assert.match(source, /targeted mitochondria/);
      assert.doesNotMatch(source, /Earlier unrelated|Later unrelated/);
      assert.equal(await page.getByLabel('File under').inputValue(), courseId);
      assert.equal(await page.getByRole('link', { name: 'Inside the mitochondria', exact: true }).getAttribute('href'), sourcePath);
      if (output === 'cards') await editor.getByRole('button', { name: /Add this card|Add these \d+ cards/ }).click();
      if (output === 'notes') {
        await editor.getByRole('button', { name: 'Save study note', exact: true }).click();
        await page.getByRole('link', { name: 'Open source lecture section', exact: true }).waitFor();
        savedNotePath = new URL(page.url()).hash;
      }
      if (output === 'quiz') await editor.getByRole('button', { name: 'Save practice quiz', exact: true }).click();
      if (output === 'exam') {
        await editor.getByRole('button', { name: 'Save and start exam', exact: true }).click();
        await page.getByRole('button', { name: 'Finish exam', exact: true }).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Finish exam', exact: true }).click();
      }
      await page.getByRole('link', { name: 'Open source lecture section', exact: true }).first().waitFor();
      await page.reload();
      await returnToSection();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(origin + savedNotePath);
    await returnToSection();
    await fixtureRecords(page, { materialId, courseId, deleting: true });
    await page.goto(origin + savedNotePath);
    await page.getByRole('link', { name: 'Open source lecture section' }).click();
    await review.getByText(/saved section heading is no longer here/).waitFor();
    await page.waitForFunction(() => Math.abs(document.querySelector('[data-testid=audio-player]')?.currentTime - 5) < .1);
    assert.equal(await picker.inputValue(), '');
  } finally {
    await browser?.close();
    try { process.kill(-server.pid); } catch { /* already stopped */ }
  }
});
