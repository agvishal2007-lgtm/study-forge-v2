const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const port = 4387;
const url = `http://localhost:${port}/`;
const covered = 'A photosystem uses pigments to absorb light energy.';
const missing = 'The electron transport chain creates a proton gradient.';
const lectureName = 'Lecture on photosynthesis.wav';

function silentWav() {
  const rate = 8000, dataLength = rate * 4;
  const wav = Buffer.alloc(44 + dataLength);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + dataLength, 4);
  wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(dataLength, 40);
  return wav;
}

async function storedNotes(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('study-forge');
      request.onsuccess = () => resolve(request.result);
      request.onerror = reject;
    });
    const rows = await new Promise((resolve, reject) => {
      const request = db.transaction('notes').objectStore('notes').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = reject;
    });
    db.close();
    return rows;
  });
}

test('lecture transcript drafts full notes or a separate addendum without overwriting existing notes', async () => {
  const server = spawn('npx', ['vite', 'preview', '--outDir', process.env.TRANSCRIPT_NOTES_TEST_DIR ?? 'dist-account', '--port', String(port), '--strictPort'],
    { cwd: path.join(__dirname, '..'), detached: true, stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 80; i++) {
      try { if ((await fetch(url)).ok) break; } catch { /* starting */ }
      await new Promise(resolve => setTimeout(resolve, 125));
    }
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await returningStudent(context);
    await context.addInitScript(transcript => { window.__testTranscript = transcript; }, `${covered} ${missing}`);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);

    await page.goto(url + '#/library');
    await page.getByTestId('file-input').setInputFiles({ name: lectureName, mimeType: 'audio/wav', buffer: silentWav() });
    await page.getByRole('link', { name: lectureName, exact: true }).click();
    const materialId = decodeURIComponent(new URL(page.url()).hash.split('/').at(-1));
    await page.getByTestId('make-transcript').waitFor();
    assert.equal(await page.getByRole('link', { name: 'Draft notes from transcript', exact: true }).count(), 0);
    await page.goto(url + `#/cards/import?reading=1&material=${materialId}&transcript=1&output=notes`);
    await page.getByRole('alert').getByText(/make a transcript first/i).waitFor();
    assert.deepEqual(await storedNotes(page), []);
    await page.getByRole('link', { name: 'Back to source' }).click();

    const courseId = 'test-lecture-course';
    const topicId = 'test-lecture-topic';
    await page.evaluate(async ({ materialId, courseId, topicId }) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('study-forge');
        request.onsuccess = () => resolve(request.result);
        request.onerror = reject;
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction(['materials', 'courses', 'topics'], 'readwrite');
        const common = { status: 'active', statusAt: 1, position: 0, createdAt: 1, updatedAt: 1 };
        tx.objectStore('courses').put({ ...common, id: courseId, name: 'Biology 201', color: '#1a7352', code: 'BIO 201', term: '' });
        tx.objectStore('topics').put({ ...common, id: topicId, courseId, name: 'Photosynthesis', heading: '' });
        const materials = tx.objectStore('materials');
        const request = materials.get(materialId);
        request.onsuccess = () => materials.put({ ...request.result, courseId, topicId });
        tx.oncomplete = resolve;
        tx.onerror = reject;
      });
      db.close();
    }, { materialId, courseId, topicId });
    await page.goto(url + '#/notes');
    await page.getByText('Make notes from class material', { exact: true }).click();
    await page.getByLabel('Saved source', { exact: true }).selectOption('file:' + materialId);
    await page.getByRole('link', { name: 'Open recording to make a transcript' }).click();
    const transcriptHeading = page.getByTestId('transcript-panel').getByRole('heading', { name: 'Transcript setup', exact: true });
    await transcriptHeading.waitFor();
    await page.waitForFunction(() => document.activeElement?.id === 'transcript-heading');
    await page.getByRole('button', { name: 'Transcribe and draft notes' }).click();

    const full = page.getByTestId('outline-import');
    const preview = full.locator('.bulk-preview');
    await page.getByRole('heading', { name: 'Draft lecture notes from transcript' }).waitFor();
    await preview.getByText(covered, { exact: true }).first().waitFor();
    await preview.getByText(missing, { exact: true }).first().waitFor();
    assert.equal(await page.getByLabel('Note detail').inputValue(), 'detailed');
    await page.getByText('Biology 201', { exact: true }).waitFor();
    const mode = page.getByLabel('Lecture notes mode');
    await mode.selectOption('gaps');
    await page.getByText(/No written notes are available/).waitFor();
    assert.equal(await full.getByRole('button', { name: 'Save lecture notes addendum' }).isDisabled(), true);
    await mode.selectOption('full');
    assert.deepEqual(await storedNotes(page), [], 'preview does not create a note');
    await full.getByRole('button', { name: 'Save study note' }).click();
    await page.getByRole('link', { name: 'Open source file', exact: true }).waitFor();
    const [whole] = await storedNotes(page);
    assert.equal(whole.materialId, materialId);
    assert.equal(whole.courseId, courseId);
    assert.equal(whole.topicId, topicId);
    assert.ok(whole.body.includes(covered) && whole.body.includes(missing));
    assert.match(whole.title, /Lecture notes$/);

    const manualId = 'manually-written-lecture-note';
    await page.evaluate(async note => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('study-forge');
        request.onsuccess = () => resolve(request.result);
        request.onerror = reject;
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction('notes', 'readwrite');
        tx.objectStore('notes').put(note);
        tx.oncomplete = resolve;
        tx.onerror = reject;
      });
      db.close();
    }, { id: manualId, title: 'My photosynthesis notes', body: covered, courseId, topicId, materialId, createdAt: 1, updatedAt: 1 });

    await page.getByRole('link', { name: 'Open source file', exact: true }).click();
    await page.getByRole('link', { name: 'Draft notes from transcript', exact: true }).click();
    await mode.selectOption('gaps');
    const checkbox = page.getByRole('checkbox', { name: /My photosynthesis notes/ });
    await checkbox.waitFor();
    assert.equal(await checkbox.isChecked(), true);
    assert.equal(await page.getByRole('checkbox', { name: /Lecture notes/ }).count(), 0, 'generated notes are not treated as manual input');
    await preview.getByText(missing, { exact: true }).first().waitFor();
    assert.equal(await preview.getByText(covered, { exact: true }).count(), 0, 'material already written is omitted');
    await full.getByRole('button', { name: 'Save lecture notes addendum' }).click();
    await page.getByRole('link', { name: 'Open source file', exact: true }).waitFor();

    const notes = await storedNotes(page);
    assert.equal(notes.length, 3);
    const addendum = notes.find(note => note.title.endsWith('Lecture notes addendum'));
    assert.ok(addendum && addendum.body.includes(missing));
    assert.ok(!addendum.body.includes(covered));
    assert.ok(addendum.body.includes('My photosynthesis notes'));
    assert.equal(addendum.materialId, materialId);
    assert.equal(addendum.courseId, courseId);
    assert.deepEqual(notes.find(note => note.id === whole.id), whole);
    assert.equal(notes.find(note => note.id === manualId).body, covered);
    assert.equal(notes.find(note => note.id === manualId).updatedAt, 1);
  } finally {
    await browser?.close();
    try { process.kill(-server.pid); } catch { /* stopped */ }
  }
});
