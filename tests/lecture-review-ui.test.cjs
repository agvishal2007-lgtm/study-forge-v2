const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const port = 4384;
const origin = `http://localhost:${port}/`;
const site = path.join(__dirname, '..');

function silentLecture() {
  const rate = 8000;
  const dataLength = rate * 12 * 2;
  const wav = Buffer.alloc(44 + dataLength);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + dataLength, 4);
  wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(dataLength, 40);
  return wav;
}

test('narrow lecture review has a keyboard path to search, timed notes, playback, and exports', async () => {
  const server = spawn('npx', ['vite', 'preview', '--outDir', process.env.LECTURE_REVIEW_TEST_DIR ?? 'dist-account', '--port', String(port), '--strictPort'],
    { cwd: site, detached: true, stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 80; i++) {
      try { if ((await fetch(origin)).ok) break; } catch { /* server starting */ }
      await new Promise(resolve => setTimeout(resolve, 125));
    }
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 360, height: 780 }, serviceWorkers: 'block', acceptDownloads: true });
    await returningStudent(context);
    await context.addInitScript(() => {
      window.__testTranscript = 'Intro to cell biology. Chromosomes line up during metaphase. Anaphase then pulls them apart.';
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(origin + '#/library');
    await page.getByTestId('file-input').setInputFiles({ name: 'Cell biology lecture.wav', mimeType: 'audio/wav', buffer: silentLecture() });
    await page.getByRole('link', { name: 'Cell biology lecture.wav', exact: true }).click();
    const player = page.getByTestId('audio-player');
    await player.waitFor();
    const materialId = decodeURIComponent(new URL(page.url()).hash.split('/').at(-1));
    await page.evaluate(async id => {
      const database = await new Promise((resolve, reject) => {
        const opening = indexedDB.open('study-forge');
        opening.onsuccess = () => resolve(opening.result);
        opening.onerror = () => reject(opening.error);
      });
      await new Promise((resolve, reject) => {
        const tx = database.transaction('notes', 'readwrite');
        const add = (body, atMs, lectureMark) => tx.objectStore('notes').put({
          id: crypto.randomUUID(), body, atMs, lectureMark, title: '', materialId: id,
          courseId: null, topicId: null, createdAt: 1, updatedAt: 1,
        });
        add('Cell division basics', 1000, 'heading');
        add('Remember why alignment matters', 5000, 'question');
        add('What happens during anaphase?', 8000, 'heading');
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      database.close();
    }, materialId);
    await page.reload();
    await page.getByTestId('make-transcript').click();
    const review = page.getByTestId('recording-notes');
    const picker = review.getByLabel('Review lecture section');
    assert.match(await picker.locator('option').nth(1).textContent(), /Cell division basics/);
    await picker.focus();
    await picker.press('ArrowDown');
    await review.getByRole('button', { name: 'Play section', exact: true }).waitFor();
    assert.equal(await review.getByTestId('moment-note').count(), 2);

    const transcriptShortcut = review.getByRole('button', { name: 'Transcript and search' });
    await transcriptShortcut.focus();
    await transcriptShortcut.press('Enter');
    const transcript = review.getByRole('region', { name: 'Transcript', exact: true });
    assert.equal(await transcript.evaluate(element => document.activeElement === element), true);
    const follow = transcript.getByRole('button', { name: 'Follow playback' });
    assert.equal(await follow.getAttribute('aria-pressed'), 'false');
    await follow.press('Enter');
    assert.equal(await follow.getAttribute('aria-pressed'), 'true');
    await transcript.getByLabel('Find in transcript').fill('metaphase');
    assert.equal(await follow.getAttribute('aria-pressed'), 'false');
    await transcript.getByText(/Chromosomes line up during metaphase/).waitFor();

    const notesShortcut = review.getByRole('button', { name: 'Pinned notes' });
    await notesShortcut.focus();
    await notesShortcut.press('Enter');
    const notes = review.getByRole('region', { name: 'Pinned notes', exact: true });
    assert.equal(await notes.evaluate(element => document.activeElement === element), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);

    await review.getByLabel('Show lecture notes').selectOption('question');
    await player.evaluate(async element => {
      await new Promise(resolve => {
        element.addEventListener('seeked', resolve, { once: true });
        element.currentTime = 9;
      });
    });
    const noteButton = review.getByRole('button', { name: 'Note at 0:09' });
    await noteButton.focus();
    await noteButton.press('Enter');
    const newNote = notes.getByRole('textbox', { name: 'Note at 0:09', exact: true });
    await newNote.waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute('placeholder') === 'Your note about this moment');
    assert.equal(await picker.inputValue(), '');
    assert.equal(await review.getByLabel('Show lecture notes').inputValue(), 'all');

    const exportPanel = review.getByRole('region', { name: 'Export lecture notes' });
    await exportPanel.getByText(/Downloads include all saved notes/).waitFor();
    const file = page.waitForEvent('download');
    await exportPanel.getByRole('button', { name: 'Download notes (.md)' }).click();
    assert.match((await file).suggestedFilename(), /Cell biology lecture notes\.md$/);
  } finally {
    await browser?.close();
    try { process.kill(-server.pid); } catch { /* server already stopped */ }
  }
});
