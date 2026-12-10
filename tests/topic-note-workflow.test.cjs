const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const port = Number(process.env.TOPIC_NOTE_TEST_PORT || 4924);
const base = 'http://127.0.0.1:' + port + '/';
const outDir = process.env.TOPIC_NOTE_DIST || 'dist';
let browser, server;

before(async () => {
  server = spawn('npx', ['--no-install', 'vite', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort', '--outDir', outDir], { stdio: 'ignore', detached: true });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(base)).ok) break; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  if (server?.pid) try { process.kill(-server.pid, 'SIGTERM'); } catch {}
});

test('on a narrow phone, chosen excerpts save as a separate topic note and preserve the source', async (t) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 760 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  t.after(() => context.close());
  await returningStudent(context);
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(base + '#/courses');
  await page.getByRole('heading', { name: 'Courses', exact: true }).waitFor();
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('study-forge');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['courses', 'topics', 'notes'], 'readwrite');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
      const ordered = { createdAt: 1, updatedAt: 1, statusAt: 1, status: 'active', position: 0 };
      for (const [id, name] of [['science', 'Environmental Science'], ['other', 'Private Course']])
        tx.objectStore('courses').put({ ...ordered, id, name, code: '', term: '', color: '#667788' });
      tx.objectStore('topics').put({ ...ordered, id: 'carbon', courseId: 'science', name: 'Carbon cycle', heading: '' });
      for (const [id, title, body, courseId, lectureMark] of [
        ['first', 'Class One', 'The carbon cycle involves the oceans.\nThe carbon cycle varies seasonally.', 'science'],
        ['second', 'Class Two', 'Respiration moves carbon through the cycle.', 'science'],
        ['other-source', 'Other Course Only', 'Carbon cycle material.', 'other'],
        ['marker', 'Marker Only', 'Carbon cycle marker', 'science', 'heading'],
        ['blank', 'Blank Note', '  ', 'science'],
      ]) tx.objectStore('notes').put({ id, title, body, courseId, lectureMark, topicId: null, materialId: null, createdAt: 1, updatedAt: 1 });
    });
  });
  const readNotes = (where = page) => where.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const request = indexedDB.open('study-forge');
      request.onsuccess = () => resolve(request.result);
    });
    const notes = await new Promise((resolve, reject) => {
      const request = db.transaction('notes').objectStore('notes').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return notes;
  });
  await page.goto(base + '#/courses/science');
  await page.getByRole('link', { name: 'Make topic notes', exact: true }).click();
  await page.getByRole('heading', { name: 'Make topic notes', exact: true }).waitFor();
  const preview = page.getByRole('button', { name: 'Preview excerpts', exact: true });
  assert.equal(await preview.isEnabled(), false);
  assert.equal(await page.getByRole('checkbox', { name: /Other Course Only|Marker Only|Blank Note/ }).count(), 0);
  await page.getByRole('checkbox', { name: 'Class One', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Class Two', exact: true }).check();
  await page.getByLabel('Topic or focus').fill('nitrogen');
  await preview.click();
  await page.getByText(/No excerpts matched this topic/).waitFor();
  assert.equal((await readNotes()).length, 5);
  await page.getByLabel('Course topic').selectOption('carbon');
  await preview.click();
  const region = page.getByRole('region', { name: 'Excerpts for Carbon cycle' });
  const first = region.getByRole('group', { name: 'Class One' });
  const second = region.getByRole('group', { name: 'Class Two' });
  assert.equal(await first.getByRole('link').getAttribute('href'), '#/notes/first');
  assert.equal(await second.getByRole('link').getAttribute('href'), '#/notes/second');
  await first.getByRole('checkbox', { name: 'The carbon cycle varies seasonally.' }).uncheck();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal((await readNotes()).length, 5);
  await page.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const request = indexedDB.open('study-forge');
      request.onsuccess = () => resolve(request.result);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction('notes', 'readwrite');
      const get = tx.objectStore('notes').get('first');
      get.onsuccess = () => tx.objectStore('notes').put({ ...get.result, updatedAt: 2 });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    });
  });
  await page.getByRole('button', { name: 'Save topic note', exact: true }).click();
  await page.getByRole('alert').getByText(/A source note or topic changed/).waitFor();
  assert.equal((await readNotes()).length, 5);
  await page.reload();
  await page.getByLabel('Course topic').selectOption('carbon');
  await page.getByRole('checkbox', { name: 'Class One', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Class Two', exact: true }).check();
  await preview.click();
  await first.getByRole('checkbox', { name: 'The carbon cycle varies seasonally.' }).uncheck();
  await page.getByRole('button', { name: 'Save topic note', exact: true }).click();
  await page.getByRole('textbox', { name: 'Title', exact: true }).waitFor();
  assert.equal(await page.getByRole('textbox', { name: 'Title', exact: true }).inputValue(), 'Carbon cycle');
  const records = await readNotes();
  assert.equal(records.length, 6);
  const generated = records.find((note) => note.title === 'Carbon cycle');
  assert.equal(generated.topicId, 'carbon');
  assert.equal(generated.noteKind, 'topic-excerpts');
  assert.equal(generated.courseId, 'science');
  assert.match(generated.body, /The carbon cycle involves the oceans/);
  assert.match(generated.body, /Respiration moves carbon through the cycle/);
  assert.doesNotMatch(generated.body, /varies seasonally/);
  assert.match(records.find((note) => note.id === 'first').body, /varies seasonally/);
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const cited = page.getByTestId('note-view').getByRole('link', { name: 'Open source note' });
  assert.deepEqual(await cited.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href'))), ['#/notes/first', '#/notes/second']);
  await cited.first().click();
  await page.waitForURL('**/#/notes/first');
  await page.waitForFunction(() => document.querySelector('input.note-title')?.value === 'Class One');
  await page.goto(base + '#/notes/topic?course=science');
  await page.getByLabel('Topic or focus').fill('oceans');
  await page.getByRole('checkbox', { name: 'Class One', exact: true }).check();
  await preview.click();
  await page.getByRole('button', { name: 'Save topic note', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('input.note-title')?.value === 'oceans');
  const custom = (await readNotes()).find((note) => note.title === 'oceans');
  assert.equal(custom.topicId, null);
  assert.equal(custom.courseId, 'science');
  assert.equal(custom.noteKind, 'topic-excerpts');
  await page.getByRole('button', { name: 'Write', exact: true }).click();
  await page.getByLabel('Your note').fill(custom.body.replace('Excerpts selected from your class notes.', 'My edited topic introduction.'));
  await page.getByTestId('save-status').getByText('Saved', { exact: true }).waitFor();

  await page.goto(base + '#/courses/science');
  const courseNotes = page.getByRole('region', { name: 'Notes', exact: true });
  await courseNotes.getByRole('heading', { name: 'Topic notes', exact: true }).waitFor();
  const topicList = courseNotes.getByRole('heading', { name: 'Topic notes', exact: true }).locator('..');
  assert.equal(await topicList.getByRole('link', { name: 'oceans', exact: true }).count(), 1);
  assert.equal(await topicList.getByRole('link', { name: 'Carbon cycle', exact: true }).count(), 1);
  assert.equal(await topicList.getByRole('link', { name: 'Class One', exact: true }).count(), 0);

  await page.goto(base + '#/settings/account');
  await page.evaluate(() => delete window.showSaveFilePicker);
  const [backup] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Create backup', exact: true }).click()]);
  const freshContext = await browser.newContext({ serviceWorkers: 'block' });
  t.after(() => freshContext.close());
  await returningStudent(freshContext);
  const freshPage = await freshContext.newPage();
  await freshPage.goto(base + '#/settings/account');
  await freshPage.getByTestId('restore-input').setInputFiles({ name: 'test-backup.zip', mimeType: 'application/zip', buffer: require('node:fs').readFileSync(await backup.path()) });
  await freshPage.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click();
  await freshPage.getByTestId('restore-report').waitFor();
  const restored = (await readNotes(freshPage)).find((note) => note.id === custom.id);
  assert.equal(restored.noteKind, 'topic-excerpts');
  assert.match(restored.body, /My edited topic introduction/);
  assert.deepEqual(pageErrors, []);
});
