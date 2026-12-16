const { revealCourseForm } = require('./workspace-navigation.cjs');
// Active, Archived, Trashed: nothing is destroyed without an explicit "remove for good".
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const PORT = 4200;
const URL_BASE = `http://localhost:${PORT}/`;
let server;
let context;
let page;
let work;
const pageErrors = [];

before(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'study-forge-lifecycle-'));
  server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: path.join(__dirname, '..'), stdio: 'ignore', detached: true });
  for (let attempt = 0; attempt < 100; attempt++) {
    try { await fetch(URL_BASE); break; } catch { await new Promise((resolve) => setTimeout(resolve, 150)); }
  }
  context = await chromium.launchPersistentContext(path.join(work, 'main'), { viewport: { width: 1280, height: 900 }, timezoneId: 'America/New_York', serviceWorkers: 'block' });
  await returningStudent(context);
  page = context.pages()[0] ?? (await context.newPage());
  page.setDefaultTimeout(15000);
  page.on('pageerror', (error) => pageErrors.push(`${error.message}${error.stack ? `\n${error.stack}` : ''}`));
  await page.goto(URL_BASE);
});

after(async () => {
  await context?.close();
  try { process.kill(-server.pid); } catch { /* already stopped */ }
  fs.rmSync(work, { recursive: true, force: true });
});

test('a course and a topic can be made', async () => {
  await page.goto(`${URL_BASE}#/courses`);
  await revealCourseForm(page);
  await page.getByLabel('Course name').fill('Biology');
  await page.getByRole('button', { name: 'Create course' }).click();
  // Creating a course opens it straight away.
  await page.getByRole('heading', { name: 'Biology', level: 1 }).waitFor();
  await page.getByLabel('New topic').fill('Cells');
  await page.getByRole('button', { name: 'Add topic' }).click();
  await page.getByRole('heading', { name: 'Cells', level: 4 }).waitFor();
});

test('archiving a topic puts it away and keeps it, and it comes back', async () => {
  await page.getByLabel('Options for topic Cells').click();
  await page.getByRole('button', { name: 'Archive topic Cells' }).click();
  await page.getByTestId('archived-topics').waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Cells', level: 4 }).count(), 0, 'it left the working list');
  await page.getByRole('button', { name: 'Put topic Cells back in use' }).click();
  await page.getByRole('heading', { name: 'Cells', level: 4 }).waitFor();
  assert.equal(await page.getByTestId('archived-topics').count(), 0);
});

test('a topic in the bin can be restored', async () => {
  if (!(await page.getByRole('button', { name: 'Move topic Cells to Trash' }).isVisible())) await page.getByLabel('Options for topic Cells').click();
  await page.getByRole('button', { name: 'Move topic Cells to Trash' }).click();
  // The offer to undo names what was binned, so the check is against the page itself.
  await page.waitForFunction(() => !document.getElementById('content').innerText.includes('Cells'));
  await page.goto(`${URL_BASE}#/trash`);
  await page.getByTestId('trash-list').waitFor();
  await page.getByRole('button', { name: 'Restore Cells' }).click();
  await page.goto(`${URL_BASE}#/courses`);
  await page.getByRole('link', { name: /Biology/ }).first().click();
  await page.getByRole('heading', { name: 'Cells', level: 4 }).waitFor();
});

test('archiving a course keeps it whole and reachable, and it comes back', async () => {
  await page.getByRole('button', { name: 'Archive course' }).click();
  await page.getByTestId('archived-courses').waitFor();
  const archived = page.getByTestId('archived-courses');
  assert.match(await archived.innerText(), /Biology/);
  // It is still reachable and its topic is still inside.
  await archived.getByRole('link', { name: 'Biology' }).click();
  await page.getByRole('heading', { name: 'Cells', level: 4 }).waitFor();
  await page.getByRole('button', { name: 'Put back in use' }).click();
  // Leaving before the change is saved would test nothing, so wait until the page shows it.
  await page.getByRole('button', { name: 'Put back in use' }).waitFor({ state: 'detached' });
  await page.goto(`${URL_BASE}#/courses`);
  // Wait for the list itself to be on screen first: checking for an absent section while the page
  // is still loading passes for the wrong reason.
  await page.getByRole('link', { name: /Biology/ }).first().waitFor();
  assert.equal(await page.getByTestId('archived-courses').count(), 0, 'it is back in use');
});

test('a course in the bin is restorable, and only "remove for good" ends it', async () => {
  await page.getByRole('link', { name: /Biology/ }).first().click();
  await page.getByRole('button', { name: 'Move to Trash' }).click();
  await page.getByRole('heading', { name: 'Courses', level: 1 }).waitFor();
  await page.goto(`${URL_BASE}#/trash`);
  await page.getByTestId('trash-list').waitFor();
  await page.getByRole('button', { name: 'Restore Biology' }).click();
  await page.goto(`${URL_BASE}#/courses`);
  await page.getByRole('link', { name: /Biology/ }).first().waitFor();

  // Now really end it.
  await page.getByRole('link', { name: /Biology/ }).first().click();
  await page.getByRole('button', { name: 'Move to Trash' }).click();
  await page.goto(`${URL_BASE}#/trash`);
  await page.getByRole('button', { name: 'Permanently delete Biology' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Permanently delete' }).click();
  await page.getByTestId('trash-message').filter({ hasText: 'Permanently deleted' }).waitFor();
  await page.goto(`${URL_BASE}#/courses`);
  assert.equal(await page.getByRole('link', { name: /Biology/ }).count(), 0, 'the course is gone for good');
});

test('deleting a course for good can take everything in it, or keep the work', async () => {
  const make = async (name, note) => {
    await page.goto(`${URL_BASE}#/courses`);
    await revealCourseForm(page);
    await page.getByLabel('Course name').fill(name);
    await page.getByRole('button', { name: 'Create course' }).click();
    await page.getByRole('heading', { name, level: 1 }).waitFor();
    const courseId = page.url().split('/courses/')[1].split(/[?/]/)[0];
    await page.evaluate(({ courseId, note }) => new Promise((resolve, reject) => {
      const open = indexedDB.open('study-forge');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction('notes', 'readwrite');
        tx.objectStore('notes').put({ id: `note-${note}`, title: note, body: 'x', courseId, topicId: null, materialId: null, createdAt: 1, updatedAt: 1 });
        tx.oncomplete = () => { open.result.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    }), { courseId, note });
    await page.getByRole('button', { name: 'Move to Trash' }).click();
    await page.getByRole('heading', { name: 'Courses', level: 1 }).waitFor();
    await page.goto(`${URL_BASE}#/trash`);
    await page.getByRole('button', { name: `Permanently delete ${name}` }).click();
    await page.getByRole('dialog').getByText('This course holds 1 note.').waitFor();
  };
  const noteIds = () => page.evaluate(() => new Promise((resolve) => {
    const open = indexedDB.open('study-forge');
    open.onsuccess = () => {
      const request = open.result.transaction('notes').objectStore('notes').getAllKeys();
      request.onsuccess = () => { open.result.close(); resolve(request.result); };
    };
  }));

  await make('Chemistry', 'kept');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete course, keep the work' }).click();
  await page.getByTestId('trash-message').filter({ hasText: 'Its work was kept' }).waitFor();
  await make('Physics', 'gone');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete everything' }).click();
  await page.getByTestId('trash-message').filter({ hasText: 'everything in it' }).waitFor();
  const ids = await noteIds();
  assert.ok(ids.includes('note-kept'), 'keeping the work keeps the note');
  assert.ok(!ids.includes('note-gone'), 'delete everything takes the note');
});

test('deleting a course can take its class times out of Google Calendar', async () => {
  const deleted = [];
  await context.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({
    contentType: 'application/javascript',
    body: `window.google = { accounts: { oauth2: { hasGrantedAllScopes: () => true, initTokenClient(config) { return { requestAccessToken: () => config.callback({ access_token: 'fake' }) }; } } } };`,
  }));
  await context.route('https://www.googleapis.com/**', (route) => {
    if (route.request().method() !== 'DELETE') return route.fulfill({ json: { email: 'fake@example.com', verified_email: true } });
    deleted.push(route.request().url().split('/').pop());
    return route.fulfill({ status: 204 });
  });
  await page.goto(`${URL_BASE}#/trash`);
  await page.evaluate(() => new Promise((resolve) => {
    const open = indexedDB.open('study-forge');
    open.onsuccess = () => {
      const tx = open.result.transaction(['courses', 'calendarEvents'], 'readwrite');
      tx.objectStore('courses').put({ id: 'art', name: 'Art', code: '', color: '#468', term: '', position: 9, status: 'trashed', statusAt: Date.now(), createdAt: 1, updatedAt: 1 });
      for (const date of ['2027-02-01', '2027-02-08']) tx.objectStore('calendarEvents').put({ id: `art-${date}`, title: 'Art', courseId: 'art', kind: 'Class', date, startTime: '09:00', endTime: '10:00', location: '', source: 'schedule', hidden: false });
      tx.oncomplete = () => { open.result.close(); resolve(); };
    };
  }));
  await page.reload();
  await page.getByRole('button', { name: 'Permanently delete Art' }).click();
  await page.waitForFunction(() => !!window.google);
  await page.getByRole('dialog').getByLabel('Also remove its class times from Google Calendar').waitFor();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete everything' }).click();
  await page.getByTestId('trash-message').filter({ hasText: 'Removed 2 class times from Google Calendar' }).waitFor();
  assert.equal(new Set(deleted).size, 2);
  assert.ok(deleted.every((id) => /^[0-9a-f]{64}$/.test(id)), 'only Study Forge’s own copies are asked for');
});

test('no uncaught errors happened during the whole run', () => {
  assert.deepEqual(pageErrors, []);
});
