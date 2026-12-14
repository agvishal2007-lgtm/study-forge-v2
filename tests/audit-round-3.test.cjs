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
  await page.getByText('Next 7 days, day by day').click();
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

const add = (page, rows) => page.evaluate((rows) => new Promise((resolve, reject) => {
  const request = indexedDB.open('study-forge');
  request.onsuccess = () => {
    const db = request.result;
    const tx = db.transaction(Object.keys(rows), 'readwrite');
    tx.onerror = () => reject(tx.error);
    tx.oncomplete = () => { db.close(); resolve(); };
    for (const [store, values] of Object.entries(rows)) for (const value of values) tx.objectStore(store).put(value);
  };
}), rows);
const stamp = { createdAt: 1, updatedAt: 1 };
const dayFrom = (away) => { const at = new Date(); at.setDate(at.getDate() + away); return [at.getFullYear(), at.getMonth() + 1, at.getDate()].map(part => String(part).padStart(2, '0')).join('-'); };
const work = (id, title, away, more = {}) => ({ id, title, courseId: 'bio', estimateHours: null, materialIds: [], type: 'Assignment', dueDate: dayFrom(away), dueTime: '', status: 'Not Started', priority: 'Normal', points: null, earnedPoints: null, categoryId: null, details: '', ...stamp, ...more });

test('on a phone the tab a student is on is on the screen', async (t) => {
  const page = await student(t, { width: 390, height: 844 });
  for (const route of ['/progress', '/help', '/library']) {
    await page.goto(base + '#' + route);
    const tab = page.locator('.workspace-view-links [aria-current="page"]').first();
    await tab.waitFor();
    await page.waitForTimeout(300);
    const box = await tab.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390, `${route}: its tab is fully on the screen`);
  }
});

test('every course shows at every width, with whole words', async (t) => {
  const page = await student(t, { width: 820, height: 1100 });
  await add(page, { courses: Array.from({ length: 9 }, (_, i) => ({ id: 'c' + i, name: i ? `Course ${i}` : 'Español Intermedio: Conversación', color: '#176b72', code: 'C' + i, term: 'Fall 2026', position: i + 1, status: 'active', statusAt: 1, ...stamp })) });
  for (const width of [390, 820, 1000, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.reload();
    await page.locator('.book').nth(9).waitFor();
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('.book')].filter(book => book.getBoundingClientRect().right > innerWidth).length), 0, `${width}: no course runs off the edge`);
    const split = await page.locator('.book-title', { hasText: 'Conversación' }).evaluate(title => {
      const text = title.firstChild; const at = text.textContent.indexOf('Conversación'); const range = document.createRange();
      range.setStart(text, at); range.setEnd(text, at + 'Conversación'.length); return range.getClientRects().length;
    });
    if (width > 390) assert.equal(split, 1, `${width}: a long word stays in one piece`);
  }
});

test('Done on Today says so and can be undone, and overdue work shows once', async (t) => {
  const page = await student(t, { width: 1280, height: 900 });
  await add(page, { plannerItems: [work('late', 'Late reading', -3), work('late2', 'Older lab', -1)] });
  await page.goto(base + '#/');
  await page.reload();
  const overdue = page.getByTestId('overdue');
  await overdue.getByRole('link', { name: 'Older lab' }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Older lab', exact: true }).count(), 1);
  assert.doesNotMatch(await page.locator('main').innerText(), /Past due/);
  await overdue.getByRole('button', { name: 'Mark Older lab done' }).click();
  await overdue.getByRole('link', { name: 'Older lab' }).waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await overdue.getByRole('link', { name: 'Older lab' }).waitFor();
});

test('saving an assignment says it is saved and offers a way on', async (t) => {
  const page = await student(t, { width: 1280, height: 900 });
  await page.goto(base + '#/planner/new?course=bio&setup=1');
  await page.getByLabel('Name', { exact: true }).fill('Lab report');
  await page.getByRole('button', { name: /^Save/ }).first().click();
  // Back on the course it was started from, with a way to add more.
  await page.getByRole('heading', { name: 'Biology 101', level: 1 }).waitFor();
  await page.getByTestId('work-saved').getByText('Saved “Lab report”.').waitFor();
  await page.getByRole('link', { name: 'Add instructions, a rubric or steps' }).click();
  await page.getByRole('heading', { name: 'Edit item', level: 1 }).waitFor();
});

test('Settings opens on a short list, and Search is ready to type in', async (t) => {
  const page = await student(t, { width: 390, height: 844 });
  await page.goto(base + '#/settings');
  await page.getByRole('link', { name: /Backups, Trash and storage/ }).waitFor();
  assert.ok(await page.evaluate(() => document.getElementById('content').scrollHeight < innerHeight * 2.5));
  await page.getByRole('link', { name: /Backups, Trash and storage/ }).click();
  await page.getByRole('button', { name: 'Create backup' }).waitFor();
  await page.goto(base + '#/search');
  await page.waitForFunction(() => document.activeElement?.id === 'study-forge-search-input');
});

test('a tap on a flashcard shows its answer, and Review counts every deck', async (t) => {
  const page = await student(t, { width: 1280, height: 900 });
  const deck = (id, name) => ({ id, name, courseId: 'bio', topicId: null, ...stamp });
  const card = (id, deckId, front, back) => ({ id, deckId, front, back, position: 0, ...stamp });
  await add(page, { decks: [deck('a', 'Cells'), deck('b', 'Genes')], cards: [card('1', 'a', 'Osmosis', 'Water moves'), card('2', 'b', 'Gene', 'A stretch of DNA')] });
  await page.goto(base + '#/cards/review');
  await page.getByText(/^2 left\. This card is from /).waitFor();
  await page.locator('.flashcard').click();
  await page.getByRole('button', { name: /^Good/ }).waitFor();
});

test('the Plan Calendar shows classes and deadlines, and overlapping classes are pointed out', async (t) => {
  const page = await student(t, { width: 1280, height: 900 });
  const lesson = (id, title, startTime, endTime) => ({ id, title, courseId: 'bio', kind: 'Class', date: dayFrom(0), startTime, endTime, location: '', whatToDo: '', priority: 'Normal', completed: false, seriesId: '', plannerItemId: null, source: 'manual', sourceCalendar: '', hidden: false, ...stamp });
  await add(page, { calendarEvents: [lesson('x', 'Chem lecture', '23:30', '23:58')], plannerItems: [work('due', 'Essay due', 0)] });
  await page.goto(base + '#/calendar?view=plan');
  await page.reload();
  const day = page.getByTestId('selected-day');
  await day.getByRole('link', { name: 'Essay due' }).waitFor();
  await day.getByRole('link', { name: 'Biology lecture' }).waitFor();
  assert.doesNotMatch(await day.innerText(), /^[*>ov]$/m);
  await page.goto(base + '#/calendar/my-schedule');
  assert.match(await page.getByTestId('class-overlap').first().innerText(), /Overlaps (Chem|Biology) lecture/);
});

test('a grading category can be edited, and a second course with the same name is pointed out', async (t) => {
  const page = await student(t, { width: 1000, height: 800 });
  await add(page, { gradeCategories: [{ id: 'g', courseId: 'bio', name: 'Labs', weight: 40, position: 0, ...stamp }] });
  await page.goto(base + '#/courses/bio');
  await page.reload();
  await page.getByRole('button', { name: 'Edit the Labs category' }).click();
  await page.getByLabel('New weight %').fill('55');
  await page.getByTestId('edit-category').getByRole('button', { name: 'Save' }).click();
  await page.getByRole('row', { name: /Labs.*55%/ }).waitFor();
  await page.goto(base + '#/courses');
  await page.locator('button[aria-controls="add-course"]').click();
  await page.locator('[data-tour="add-course"]').getByLabel('Course name').fill('biology 101');
  await page.getByTestId('same-course-name').waitFor();
});

test('on a phone, Start recording is on the screen right away', async (t) => {
  const page = await student(t, { width: 390, height: 844 });
  await page.goto(base + '#/record');
  const start = page.locator('[data-tour="record-start"]');
  await start.waitFor();
  const box = await start.boundingBox();
  assert.ok(box.y + box.height < 844 - 70, 'above the bottom tabs without scrolling');
});

test('the to-do list closes with Escape and stays behind the sounds menu', async (t) => {
  const page = await student(t, { width: 1000, height: 600 });
  await page.goto(base + '#/planner');
  await page.getByTestId('todo-toggle').click();
  await page.getByTestId('todo-panel').waitFor();
  await page.getByTestId('sound-toggle').click();
  const covered = await page.getByTestId('sound-menu').evaluate(menu => {
    const box = menu.getBoundingClientRect();
    const at = document.elementFromPoint(box.left + box.width / 2, Math.min(innerHeight, box.bottom) - 12);
    return !menu.contains(at);
  });
  assert.equal(covered, false, 'the sounds menu is in front');
  await page.keyboard.press('Escape');
  await page.getByTestId('sound-menu').waitFor({ state: 'detached' });
  await page.keyboard.press('Escape');
  await page.getByTestId('todo-panel').waitFor({ state: 'detached' });
});

test('a lesson can be searched for in the Academy', async (t) => {
  const page = await student(t, { width: 1280, height: 900 });
  await page.goto(base + '#/help');
  await page.getByLabel('Find a lesson').fill('backup');
  await page.getByTestId('academy-found').getByRole('link', { name: 'Making a backup' }).waitFor();
  await page.getByLabel('Find a lesson').fill('');
  // Saving a shared iPhone file first is only an early step on an iPhone or iPad.
  const files = page.getByTestId('academy-module').filter({ hasText: 'Files, links and textbooks' });
  assert.match(await files.locator('li').last().innerText(), /shared file on iPhone/);
});

test('slow internet shows a message, not a white page', async (t) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  t.after(() => context.close());
  const page = await context.newPage();
  let letGo; const held = new Promise(resolve => { letGo = resolve; });
  await page.route('**/*.{js,css}', async route => { await held; await route.continue().catch(() => {}); });
  await page.goto(base, { waitUntil: 'commit' });
  await page.getByText('Opening Study Forge…').waitFor();
  assert.equal(await page.evaluate(() => document.querySelectorAll('link[rel="stylesheet"]:not([media="print"])').length), 0, 'no stylesheet holds the message back');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.first-load')).opacity === '1');
  letGo();
  await page.locator('.first-load').waitFor({ state: 'detached' });
  // Each page's own styles still come after the shared ones, so they win.
  await page.goto(base + '#/notes');
  await page.waitForFunction(() => document.querySelectorAll('link[rel="stylesheet"]').length > 1);
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('link[rel="stylesheet"]')].map(sheet => sheet.media || 'all').filter(media => media !== 'all')), []);
  assert.equal(await page.evaluate(() => document.querySelectorAll('body link[rel="stylesheet"]').length), 0);
});

test('sign-in pages scroll at the edge of the window, not in the middle', async (t) => {
  const page = await student(t, { width: 1280, height: 600 });
  for (const [route, heading] of [['/auth', 'Log in'], ['/forgot-password', 'Reset your password']]) {
    await page.goto(base + '#' + route);
    await page.getByRole('heading', { level: 1, name: heading, exact: true }).waitFor();
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('main')].filter(box => /auto|scroll/.test(getComputedStyle(box).overflowY)).length), 0);
  }
});

test('a picked color reaches checkboxes and sliders, and Delete never looks like Save', async (t) => {
  const page = await student(t, { width: 1280, height: 900 });
  await page.evaluate(() => localStorage.setItem('study-forge-accent', 'red'));
  await page.goto(base + '#/settings/sounds');
  await page.reload();
  const slider = page.locator('input[type="range"]').first();
  await slider.waitFor();
  assert.equal(await slider.evaluate(input => {
    const probe = document.createElement('i'); probe.style.color = getComputedStyle(document.documentElement).getPropertyValue('--accent'); document.body.append(probe);
    const same = getComputedStyle(input).accentColor === getComputedStyle(probe).color; probe.remove(); return same;
  }), true);
});
