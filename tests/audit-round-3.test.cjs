// Fixes from the third audit on Dec 13, 2026, checked so they stay fixed.
const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const port = Number(process.env.AUDIT_ROUND_3_PORT || 4613);
const base = `http://localhost:${port}/`;
let server, browser;

before(async () => {
  server = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore', detached: true });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(base)).ok) break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  if (server?.pid) try { process.kill(-server.pid); } catch {}
});

/** A student with a class today, a day off this week, an exam, and a practice set. */
async function student(t, viewport) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  t.after(() => context.close());
  await returningStudent(context);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(base + '#/courses');
  await page.getByRole('heading', { name: 'Courses', exact: true }).waitFor();
  await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('study-forge');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const now = Date.now();
      const day = (away) => { const at = new Date(); at.setDate(at.getDate() + away); return [at.getFullYear(), at.getMonth() + 1, at.getDate()].map(part => String(part).padStart(2, '0')).join('-'); };
      const event = (id, title, kind, date, startTime, endTime) => ({ id, title, courseId: 'bio', kind, date, startTime, endTime, location: 'Science Hall 204', whatToDo: '', priority: 'Normal', completed: false, seriesId: '', plannerItemId: null, source: 'manual', sourceCalendar: '', hidden: false, createdAt: now, updatedAt: now });
      const tx = db.transaction(['courses', 'plannerItems', 'calendarEvents', 'practiceSets', 'practiceQuestions'], 'readwrite');
      tx.onerror = () => reject(tx.error);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.objectStore('courses').put({ id: 'bio', name: 'Biology 101', color: '#176b72', code: 'BIO 101', term: 'Fall 2026', position: 0, status: 'active', statusAt: now, createdAt: now, updatedAt: now });
      tx.objectStore('plannerItems').put({ id: 'final', title: 'Final exam', courseId: 'bio', estimateHours: null, materialIds: [], type: 'Exam', dueDate: day(4), dueTime: '', status: 'Not Started', priority: 'Normal', points: null, earnedPoints: null, categoryId: null, details: '', createdAt: now, updatedAt: now });
      tx.objectStore('calendarEvents').put(event('class', 'Biology lecture', 'Class', day(0), '23:00', '23:59'));
      tx.objectStore('calendarEvents').put(event('off', 'Reading day', 'No classes', day(3), '', ''));
      tx.objectStore('practiceSets').put({ id: 'set', name: 'Unit 1', courseId: 'bio', topicId: null, createdAt: now, updatedAt: now });
      tx.objectStore('practiceQuestions').put({ id: 'q1', setId: 'set', kind: 'short', prompt: 'What moves in osmosis?', options: [], correctOption: null, accepted: ['water'], modelAnswer: 'Water', explanation: '', topic: 'Cells', position: 0, createdAt: now, updatedAt: now });
    };
  }));
  return page;
}

const place = (page) => page.evaluate(() => Math.round(document.getElementById('content').scrollTop));

for (const viewport of [{ width: 1000, height: 700 }, { width: 390, height: 844 }]) {
  test(`a page opens at its top, and Back returns to the same place, at ${viewport.width} wide`, async (t) => {
    const page = await student(t, viewport);
    await page.goto(base + '#/exams');
    await page.getByTestId('revision-checklist').waitFor();
    await page.evaluate(() => document.getElementById('content').scrollTo(0, 400));
    await page.waitForFunction(() => document.getElementById('content').scrollTop === 400);
    await page.waitForTimeout(100);
    await page.getByRole('link', { name: 'Manage', exact: true }).filter({ visible: true }).first().click();
    await page.getByRole('heading', { name: 'Settings', level: 1 }).waitFor();
    assert.equal(await place(page), 0);
    await page.goBack();
    await page.getByTestId('revision-checklist').waitFor();
    await page.waitForFunction(() => document.getElementById('content').scrollTop === 400);
  });
}

test('an assignment left half typed is still there, and can be started over', async (t) => {
  const page = await student(t, { width: 1280, height: 800 });
  const name = page.getByLabel('Name', { exact: true });
  await page.goto(base + '#/planner');
  await page.goto(base + '#/planner/new');
  await name.fill('Chem lab');
  await page.goBack();
  await name.waitFor({ state: 'detached' });
  // Another Add button opens an empty form that points back to the unfinished one.
  await page.goto(base + '#/planner/new?course=bio');
  await page.getByTestId('other-draft').waitFor();
  assert.equal(await name.inputValue(), '');
  await page.getByRole('link', { name: 'Finish it' }).click();
  await page.getByTestId('draft-back').waitFor();
  assert.equal(await name.inputValue(), 'Chem lab');
  await page.getByRole('button', { name: 'Start over' }).click();
  await page.getByTestId('draft-back').waitFor({ state: 'detached' });
  assert.equal(await name.inputValue(), '');
  // Saving, or Cancel, leaves nothing behind.
  await name.fill('Essay');
  await page.getByRole('link', { name: 'Cancel' }).first().click();
  await name.waitFor({ state: 'detached' });
  await page.goto(base + '#/planner/new');
  await name.waitFor();
  assert.equal(await name.inputValue(), '');
  // An edit to something already saved comes back too, beside the saved version.
  await page.goto(base + '#/planner/final');
  await page.waitForFunction(() => [...document.querySelectorAll('input')].some(box => box.value === 'Final exam'));
  await name.fill('Final exam, changed');
  await page.goBack();
  await page.goto(base + '#/planner/final');
  await page.getByTestId('draft-back').waitFor();
  assert.equal(await name.inputValue(), 'Final exam, changed');
  await page.getByRole('button', { name: 'Go back to the saved version' }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('input')].some(box => box.value === 'Final exam'));
});

for (const width of [390, 820, 1000, 1280]) {
  test(`Today's Plan, Exam Hall and Start buttons are readable at ${width} wide`, async (t) => {
    const page = await student(t, { width, height: 900 });
    await page.goto(base + '#/calendar');
    await page.getByTestId('plan-row').waitFor();
    const squeezed = await page.getByTestId('plan-row').first().evaluate(row => [...row.children].filter(cell => {
      const box = cell.getBoundingClientRect();
      return box.width > 0 && box.width < 60;
    }).length);
    assert.equal(squeezed, 0, 'no column is a few letters wide');

    await page.goto(base + '#/exams');
    const checklist = page.getByTestId('revision-checklist');
    await checklist.waitFor();
    const shoved = await checklist.evaluate(card => [...card.querySelectorAll('.dash-what, .dash-next')]
      .filter(part => Math.abs(part.getBoundingClientRect().left - card.querySelector('h2').getBoundingClientRect().left) > 2).length);
    assert.equal(shoved, 0, 'every line starts under its heading');

    await page.goto(base + '#/practice');
    const start = page.getByRole('link', { name: 'Start Unit 1' });
    await start.waitFor();
    assert.ok((await start.boundingBox()).width < 160, 'the button is the size of its word');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });
}

test('Next 7 days says which day has no classes', async (t) => {
  const page = await student(t, { width: 1280, height: 800 });
  await page.goto(base + '#/');
  const off = page.getByTestId('week-day').filter({ hasText: 'Reading day' });
  await off.waitFor();
  assert.match(await off.innerText(), /No classes: Reading day/);
  assert.doesNotMatch(await off.innerText(), /Nothing planned/);
});

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  test(`the app can't slide up inside its own window at ${viewport.width} wide`, async (t) => {
    const page = await student(t, viewport);
    for (const route of ['/', '/planner', '/courses/bio', '/exams', '/calendar']) {
      await page.goto(base + '#' + route);
      await page.getByRole('heading', { level: 1 }).first().waitFor();
      await page.waitForTimeout(500);
      assert.equal(await page.evaluate(() => { window.scrollTo(0, 500); return window.scrollY; }), 0, `${route} has nothing below the window`);
    }
  });
}
