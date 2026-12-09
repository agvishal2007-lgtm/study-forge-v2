const { revealCourseForm } = require('./workspace-navigation.cjs');
// Exercise real app-shell caching, IndexedDB records, and file playback with the network off.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const port = Number(process.env.OFFLINE_PACK_PORT || 4638);
const url = `http://localhost:${port}/`;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-unit-pack-'));
const errors = [];
let server, context, page;

before(async () => {
  const dir = process.env.STUDY_FORGE_PREVIEW_DIR;
  server = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort', ...(dir ? ['--outDir', dir] : [])], {
    cwd: path.join(__dirname, '..'), stdio: 'ignore', detached: true,
  });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(url)).ok) break; } catch { /* still starting */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  context = await chromium.launchPersistentContext(path.join(work, 'profile'), {
    viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true,
  });
  await returningStudent(context);
  page = context.pages()[0] ?? await context.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => errors.push(error.message));
});

after(async () => {
  await context?.close();
  try { if (server) process.kill(-server.pid); } catch { /* already stopped */ }
  fs.rmSync(work, { recursive: true, force: true });
  assert.deepEqual(errors, []);
});

const WAV = (() => {
  const payload = 16000;
  const wav = Buffer.alloc(44 + payload);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(payload, 40);
  return wav;
})();

test('course packs open notes, decks, and a local WAV after a real offline reload', { timeout: 100000 }, async () => {
  await page.goto(url + '#/courses');
  await revealCourseForm(page);
  await page.getByLabel('Course name').fill('Biology');
  await page.getByRole('button', { name: 'Create course' }).click();
  await page.getByRole('heading', { name: 'Biology', exact: true }).waitFor();
  const courseUrl = page.url();
  const courseId = courseUrl.split('/').pop();

  // Seed existing course materials through the same stores used by the regular editors.
  // The audio itself is imported through the normal app entry point, not a fake blob.
  await page.evaluate(async courseId => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('study-forge');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(['notes', 'decks', 'cards', 'materials'], 'readwrite');
    const now = Date.now();
    tx.objectStore('notes').put({ id: 'unit-note', title: 'Unit notes', body: 'Mitosis and meiosis.', courseId, topicId: null, materialId: null, createdAt: now, updatedAt: now });
    tx.objectStore('notes').put({ id: 'outside-note', title: 'Other class note', body: 'Unfiled note.', courseId: null, topicId: null, materialId: null, createdAt: now, updatedAt: now });
    tx.objectStore('decks').put({ id: 'unit-deck', name: 'Unit cards', courseId, topicId: null, createdAt: now, updatedAt: now });
    tx.objectStore('cards').put({ id: 'unit-card', deckId: 'unit-deck', front: 'What is mitosis?', back: 'A type of cell division.', createdAt: now, updatedAt: now });
    const base = { courseId, topicId: null, size: 0, mimeType: '', category: 'other', status: 'active', statusAt: now, createdAt: now, updatedAt: now };
    tx.objectStore('materials').put({ ...base, id: 'external', name: 'External reading', kind: 'link', hash: '', url: 'https://example.org/' });
    tx.objectStore('materials').put({ ...base, id: 'missing', name: 'Cloud-only handout.pdf', kind: 'upload', size: 300, hash: 'cloud', url: '', driveFileId: 'cloud-only' });
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = () => reject(tx.error); });
    db.close();
  }, courseId);

  await page.goto(url + '#/import-from-files');
  await page.getByLabel('Save to').selectOption(courseId);
  await page.getByTestId('file-input').setInputFiles({ name: 'Study podcast.wav', mimeType: 'audio/wav', buffer: WAV });
  await page.getByRole('button', { name: 'Clear finished' }).click();
  await page.goto(courseUrl);
  await page.getByRole('link', { name: 'Offline study packs', exact: true }).click();
  const packSection = page.getByRole('region', { name: 'Offline study packs', exact: true });
  await packSection.getByRole('button', { name: 'New study pack', exact: true }).click();
  await packSection.getByLabel('Pack name').fill('Cell division');
  await packSection.getByRole('checkbox', { name: /Unit notes/ }).check();
  await packSection.getByRole('checkbox', { name: /Unit cards/ }).check();
  await packSection.getByRole('checkbox', { name: /Study podcast.wav/ }).check();
  assert.ok(await packSection.getByRole('checkbox', { name: /External reading/ }).isDisabled());
  assert.ok(await packSection.getByRole('checkbox', { name: /Cloud-only handout/ }).isDisabled());
  assert.equal(await packSection.getByRole('checkbox', { name: /Other class note/ }).count(), 0);
  await packSection.getByRole('button', { name: 'Save study pack' }).click();
  await packSection.getByText(/Ready offline · 3 of 3 items available · 16 KB/).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const packsUrl = page.url();
  await context.setOffline(true);
  await page.reload();
  await packSection.getByText(/Ready offline · 3 of 3/).waitFor();
  await packSection.getByRole('link', { name: 'Unit notes', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).waitFor();
  assert.equal(await page.getByLabel('Title', { exact: true }).inputValue(), 'Unit notes');
  assert.match(await page.locator('textarea.note-body').inputValue(), /Mitosis and meiosis/);

  await page.goto(packsUrl);
  await packSection.getByRole('link', { name: 'Unit cards', exact: true }).click();
  await page.getByTestId('card-row').getByText('What is mitosis?', { exact: true }).waitFor();

  await page.goto(packsUrl);
  await packSection.getByRole('link', { name: 'Study podcast.wav', exact: true }).click();
  const audio = page.getByTestId('audio-player');
  await audio.waitFor();
  await page.waitForFunction(() => document.querySelector('audio[data-testid="audio-player"]')?.duration === 1);
  await audio.evaluate(element => element.play());
  await page.waitForFunction(() => document.querySelector('audio[data-testid="audio-player"]')?.currentTime > .05);
  assert.equal(await page.evaluate(() => navigator.onLine), false);

  await page.goto(packsUrl);
  await packSection.getByRole('button', { name: 'Remove pack', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove pack', exact: true }).click();
  await packSection.getByText('Pack removed. Your original materials are unchanged.').waitFor();
  assert.equal(await packSection.getByRole('link', { name: 'Study podcast.wav' }).count(), 0);
  await page.goto(url + '#/library');
  await page.getByRole('link', { name: 'Study podcast.wav', exact: true }).waitFor();
});
