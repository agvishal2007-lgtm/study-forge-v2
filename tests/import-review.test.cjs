const { revealCourseForm } = require('./workspace-navigation.cjs');
// What a student sees on Courses after an import. The import itself is covered by the calendar tests.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const PORT = 4236;
const URL_BASE = `http://localhost:${PORT}/`;
let server;
let browser;
let page;
const pageErrors = [];

before(async () => {
  server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: path.join(__dirname, '..'), stdio: 'ignore', detached: true });
  for (let attempt = 0; attempt < 100; attempt++) {
    try { await fetch(URL_BASE); break; } catch { await new Promise((resolve) => setTimeout(resolve, 150)); }
  }
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await returningStudent(page);
  page.setDefaultTimeout(15000);
  page.on('pageerror', (error) => pageErrors.push(`${error.message}${error.stack ? `\n${error.stack}` : ''}`));
  await page.goto(URL_BASE);
});

after(async () => {
  await browser?.close();
  try { process.kill(-server.pid); } catch { /* already stopped */ }
});

const addCourse = async (name) => {
  await page.goto(`${URL_BASE}#/courses`);
  await revealCourseForm(page);
  await page.getByLabel('Course name').fill(name);
  await page.getByRole('button', { name: 'Create course' }).click();
  await page.getByRole('heading', { name, level: 1 }).waitFor();
  return page.url().split('/courses/')[1];
};

/** Marks courses as having come from a calendar, the way an import does. */
const markAsImported = (ids) => page.evaluate(async (courseIds) => {
  await new Promise((resolve, reject) => {
    const open = indexedDB.open('study-forge');
    open.onsuccess = () => {
      const tx = open.result.transaction('studyState', 'readwrite');
      tx.objectStore('studyState').put({ id: 'import-review', value: { courseIds, at: Date.now(), explained: false }, updatedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    };
    open.onerror = () => reject(open.error);
  });
}, ids);

test('courses from a schedule import keep their names, with no notice asking to review them', async () => {
  // Imports now take the course name from the schedule, so there is nothing to explain or fix.
  const one = await addCourse('Financial Accounting');
  await markAsImported([one]);
  await page.goto(`${URL_BASE}#/courses`);
  await page.getByRole('link', { name: /Financial Accounting/ }).first().waitFor();
  assert.equal(await page.getByTestId('import-notice').count(), 0);
  assert.equal(await page.getByText(/came from an import/).count(), 0);
});

test('no uncaught errors happened during the whole run', () => {
  assert.deepEqual(pageErrors, []);
});

test('a to-do is written down in the + menu, not in the planner form', async () => {
  await page.goto(`${URL_BASE}#/`);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('heading', { name: 'Add to Study Forge' }).waitFor();
  await page.getByRole('button', { name: /^To-do/ }).click();
  // It is asked for here, rather than sending the student to the planner to fill in a form.
  const form = page.getByTestId('quick-todo');
  await form.waitFor();
  assert.equal(new URL(page.url()).hash || '#/', '#/', 'it should not navigate away');
  // Three things asked, and nothing else.
  await page.getByTestId('quick-todo-text').fill('Email Mr Harris about the lab');
  await page.getByTestId('quick-todo-due').fill('2026-12-01');
  await page.getByTestId('quick-todo-list').selectOption({ label: 'Personal' });
  await page.getByRole('button', { name: 'Add it', exact: true }).click();
  await page.getByTestId('quick-todo-saved').filter({ hasText: 'Added to Personal' }).waitFor();
  // The box clears so a second one can be written without closing anything.
  assert.equal(await page.getByTestId('quick-todo-text').inputValue(), '');

  // It is a to-do in the planner, not an assignment pretending to be one.
  await page.goto(`${URL_BASE}#/planner`);
  const row = page.getByTestId('planner-row').filter({ hasText: 'Email Mr Harris about the lab' });
  await row.waitFor();
  await row.filter({ hasText: 'To-do' }).waitFor();
});
