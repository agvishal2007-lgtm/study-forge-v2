const { revealCourseForm } = require('./workspace-navigation.cjs');
// Organizing: semesters, custom headings, renaming, reordering and breadcrumbs.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const rules = () => import('../src/data/courseRules.ts');

const topic = (id, name, heading, position) => ({ id, name, heading, position, createdAt: position, courseId: 'c', status: 'active', statusAt: 0, updatedAt: 0 });
const course = (id, name, term, position) => ({ id, name, term, position, createdAt: position, code: '', color: '#000', status: 'active', statusAt: 0, updatedAt: 0 });

test('things sort by where the student put them, falling back to when they were made', async () => {
  const { byPlace } = await rules();
  const list = [{ position: 1, createdAt: 5 }, { position: 0, createdAt: 9 }, { position: 1, createdAt: 2 }];
  assert.deepEqual([...list].sort(byPlace).map((item) => item.createdAt), [9, 2, 5]);
});

test('moving swaps with the neighbour, and does nothing at the ends', async () => {
  const { reordered } = await rules();
  const list = [topic('a', 'A', '', 0), topic('b', 'B', '', 1), topic('c', 'C', '', 2)];
  assert.deepEqual(reordered(list, 'b', 'up').map((t) => t.id), ['b', 'a', 'c']);
  assert.deepEqual(reordered(list, 'b', 'down').map((t) => t.id), ['a', 'c', 'b']);
  assert.equal(reordered(list, 'a', 'up'), null, 'the first cannot move up');
  assert.equal(reordered(list, 'c', 'down'), null, 'the last cannot move down');
  assert.equal(reordered(list, 'missing', 'up'), null);
});

test('dropping shifts the cards between the source and target without mutating the input', async () => {
  const { reorderedTo } = await rules();
  const list = ['a', 'b', 'c', 'd'].map((id, i) => course(id, id, 'Fall', i));
  assert.deepEqual(reorderedTo(list, 'a', 'd').map((item) => item.id), ['b', 'c', 'd', 'a']);
  assert.deepEqual(reorderedTo(list, 'd', 'a').map((item) => item.id), ['d', 'a', 'b', 'c']);
  assert.equal(reorderedTo(list, 'a', 'a'), null);
  assert.equal(reorderedTo(list, 'a', 'other-group'), null);
  assert.deepEqual(list.map((item) => item.id), ['a', 'b', 'c', 'd']);
});

test('topics group under their headings, ungrouped ones first', async () => {
  const { groupTopics } = await rules();
  const groups = groupTopics([
    topic('a', 'A', 'Chapter 2', 0),
    topic('b', 'B', '', 1),
    topic('c', 'C', 'Chapter 2', 2),
    topic('d', 'D', 'Chapter 1', 3),
  ]);
  assert.deepEqual(groups.map((group) => group.heading), ['', 'Chapter 2', 'Chapter 1'], 'ungrouped first, then first-seen order');
  assert.deepEqual(groups[1].topics.map((t) => t.id), ['a', 'c']);
});

test('courses group by semester, with independent study last', async () => {
  const { groupCourses } = await rules();
  const groups = groupCourses([
    course('a', 'A', '', 0),
    course('b', 'B', 'Spring 2027', 1),
    course('c', 'C', 'Fall 2026', 2),
    course('d', 'D', 'Fall 2026', 3),
  ]);
  assert.deepEqual(groups.map((group) => group.term), ['Fall 2026', 'Spring 2027', ''], 'no semester comes last');
  assert.deepEqual(groups[0].courses.map((c) => c.id), ['c', 'd']);
});

test('a class that runs all year sits above the terms, not inside one of them', async () => {
  const { groupCourses, ALL_YEAR } = await rules();
  const allYear = (id, name, term, position) => ({ ...course(id, name, term, position), allYear: true });
  const groups = groupCourses([
    course('a', 'Chemistry', 'Spring 2027', 0),
    allYear('b', 'Band', 'Fall 2026', 1),
    course('c', 'English', 'Fall 2026', 2),
    course('d', 'Study hall', '', 3),
  ]);
  // All year first, then the terms in order, then anything with no term at all.
  assert.deepEqual(groups.map((group) => group.term), [ALL_YEAR, 'Fall 2026', 'Spring 2027', '']);
  assert.deepEqual(groups[0].courses.map((one) => one.id), ['b'], 'the all-year class is only here');
  // It appears once in total. Listing it under every term would make one class look like several.
  const seen = groups.flatMap((group) => group.courses.map((one) => one.id)).filter((id) => id === 'b');
  assert.equal(seen.length, 1);
  // With no all-year class, nothing changes about the old grouping.
  const plain = groupCourses([course('a', 'A', 'Fall 2026', 0), course('b', 'B', '', 1)]);
  assert.deepEqual(plain.map((group) => group.term), ['Fall 2026', '']);
});

const PORT = 4203;
const URL_BASE = `http://localhost:${PORT}/`;
let server;
let context;
let page;
let work;
const pageErrors = [];
const order = async (testid) => (await page.getByTestId(testid).innerText()).replace(/\s+/g, ' ');

before(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'study-forge-organize-'));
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

test('a course can be renamed and given a code and a semester', async () => {
  await page.goto(`${URL_BASE}#/courses`);
  await revealCourseForm(page);
  await page.getByLabel('Course name').fill('Acconting');
  await page.getByRole('button', { name: 'Create course' }).click();
  await page.getByRole('heading', { name: 'Acconting', level: 1 }).waitFor();

  await page.getByRole('button', { name: 'Edit course' }).click();
  await page.getByTestId('edit-course').getByLabel('Course name').fill('Accounting');
  await page.getByTestId('edit-course').getByLabel('Course code').fill('ACC 211');
  await page.getByTestId('edit-course').getByLabel('Semester').fill('Fall 2026');
  await page.getByRole('button', { name: 'Save course' }).click();
  await page.getByRole('heading', { name: 'Accounting', level: 1 }).waitFor();
  const header = await page.locator('.course-head').innerText();
  assert.match(header, /ACC 211/);
  assert.match(header, /Fall 2026/);
});

test('there is a trail back to Courses', async () => {
  const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
  await crumbs.waitFor();
  await crumbs.getByRole('link', { name: 'Courses' }).click();
  await page.getByRole('heading', { name: 'Courses', level: 1 }).waitFor();
  await page.getByRole('link', { name: /Accounting/ }).first().click();
  await page.getByRole('heading', { name: 'Accounting', level: 1 }).waitFor();
});

test('topics sit under headings the student names', async () => {
  const add = async (name, heading) => {
    await page.getByLabel('New topic').fill(name);
    await page.getByLabel('Under heading').first().fill(heading);
    await page.getByRole('button', { name: 'Add topic' }).click();
    await page.getByRole('heading', { name, level: 4 }).waitFor();
  };
  await add('Ledgers', 'Chapter 1');
  await add('Journals', 'Chapter 1');
  await add('Trial balance', 'Chapter 2');
  const chapterOne = await order('group-Chapter 1');
  assert.match(chapterOne, /Chapter 1/);
  assert.ok(chapterOne.indexOf('Ledgers') < chapterOne.indexOf('Journals'), 'added in order');
  assert.match(await order('group-Chapter 2'), /Trial balance/);
});

test('a topic moves up and down within its heading', async () => {
  await page.getByLabel('Options for topic Journals').click();
  await page.getByRole('button', { name: 'Move topic Journals up' }).click();
  await page.waitForFunction(() => {
    const group = document.querySelector('[data-testid="group-Chapter 1"]');
    return group && group.innerText.indexOf('Journals') < group.innerText.indexOf('Ledgers');
  });
  const moved = await order('group-Chapter 1');
  assert.ok(moved.indexOf('Journals') < moved.indexOf('Ledgers'), 'Journals moved above Ledgers');
});

test('a topic can be renamed and moved to another heading', async () => {
  if (!(await page.getByRole('button', { name: 'Rename topic Ledgers' }).isVisible())) await page.getByLabel('Options for topic Ledgers').click();
  await page.getByRole('button', { name: 'Rename topic Ledgers' }).click();
  await page.getByLabel('Topic name').fill('The ledger');
  await page.locator('form').filter({ has: page.getByLabel('Topic name') }).getByLabel('Under heading').fill('Chapter 2');
  await page.getByRole('button', { name: 'Save topic' }).click();
  await page.getByRole('heading', { name: 'The ledger', level: 4 }).waitFor();
  assert.match(await order('group-Chapter 2'), /The ledger/);
  assert.doesNotMatch(await order('group-Chapter 1'), /ledger/);
});

test('courses group by semester and can be arranged within one', async () => {
  await page.goto(`${URL_BASE}#/courses`);
  await revealCourseForm(page);
  await page.getByLabel('Course name').fill('Biology');
  await page.getByRole('button', { name: 'Create course' }).click();
  await page.getByRole('heading', { name: 'Biology', level: 1 }).waitFor();
  await page.getByRole('button', { name: 'Edit course' }).click();
  await page.getByTestId('edit-course').getByLabel('Semester').fill('Fall 2026');
  await page.getByRole('button', { name: 'Save course' }).click();

  await page.goto(`${URL_BASE}#/courses`);
  await page.getByRole('heading', { name: 'Fall 2026' }).waitFor();
  const list = page.getByRole('region', { name: 'Fall 2026' });
  const names = () => list.locator('.book-title').allTextContents();
  assert.deepEqual(await names(), ['Accounting', 'Biology']);
  assert.equal(await page.getByRole('button', { name: 'Arrange courses' }).count(), 0);
  const handle = list.getByRole('button', { name: 'Reorder Biology' });
  const bounds = await handle.boundingBox();
  const target = await list.getByRole('link', { name: /Accounting/ }).boundingBox();
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + 32, target.y + 100, { steps: 8 });
  await list.locator('[data-drop-target="true"]').waitFor();
  await page.mouse.up();
  await list.getByRole('status').filter({ hasText: 'Biology moved to position 1 of 2.' }).waitFor();
  await page.reload();
  await list.getByRole('button', { name: 'Reorder Biology' }).waitFor();
  assert.deepEqual(await names(), ['Biology', 'Accounting'], 'the dragged order survives reload');
  await handle.focus();
  await handle.press('Enter');
  assert.ok(await list.getByRole('button', { name: 'Move Biology earlier' }).isDisabled());
  await list.getByRole('button', { name: 'Move Biology later' }).press('Enter');
  await list.getByRole('status').filter({ hasText: 'Biology moved to position 2 of 2.' }).waitFor();
  assert.deepEqual(await names(), ['Accounting', 'Biology']);
});

test('a course with no semester is kept separate', async () => {
  await revealCourseForm(page);
  await page.getByLabel('Course name').fill('Independent reading');
  await page.getByRole('button', { name: 'Create course' }).click();
  await page.getByRole('heading', { name: 'Independent reading', level: 1 }).waitFor();
  await page.goto(`${URL_BASE}#/courses`);
  await page.getByRole('heading', { name: 'No semester' }).waitFor();
  const section = page.getByRole('region', { name: 'Courses with no semester' });
  assert.match(await section.innerText(), /Independent reading/);
});

test('dropping on a card in a different group does not move it', async () => {
  const semester = page.getByRole('region', { name: 'Fall 2026' });
  const other = page.getByRole('region', { name: 'Courses with no semester' });
  await other.getByRole('link', { name: /Independent reading/ }).scrollIntoViewIfNeeded();
  const from = await semester.getByRole('button', { name: 'Reorder Biology' }).boundingBox();
  const to = await other.getByRole('link', { name: /Independent reading/ }).boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x - 15, from.y + 24);
  await semester.locator('[data-dragging="true"]').waitFor();
  await page.mouse.move(to.x + 32, to.y + 60, { steps: 8 });
  await page.mouse.up();
  assert.deepEqual(await semester.locator('.book-title').allTextContents(), ['Accounting', 'Biology']);
  assert.deepEqual(await other.locator('.book-title').allTextContents(), ['Independent reading']);
});

test('phone touch reorders a card without changing another group', async () => {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${URL_BASE}#/courses`);
  const list = page.getByRole('region', { name: 'Fall 2026' });
  const handle = list.getByRole('button', { name: 'Reorder Biology' });
  await handle.scrollIntoViewIfNeeded();
  const from = await handle.boundingBox();
  const target = await list.getByRole('link', { name: /Accounting/ }).boundingBox();
  const separate = page.getByRole('region', { name: 'Courses with no semester' });
  assert.equal(await separate.getByRole('button', { name: /Reorder/ }).count(), 0);
  async function dispatch(type, x, y) {
    await cdp.send('Input.dispatchTouchEvent', {
      type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y }],
    });
  }
  await dispatch('touchStart', from.x + from.width / 2, from.y + from.height / 2);
  await dispatch('touchMove', target.x + 28, target.y + 80);
  await list.locator('[data-drop-target="true"]').waitFor();
  await dispatch('touchCancel');
  assert.deepEqual(await list.locator('.book-title').allTextContents(), ['Accounting', 'Biology']);
  await dispatch('touchStart', from.x + from.width / 2, from.y + from.height / 2);
  await dispatch('touchMove', target.x + 28, target.y + 80);
  await list.locator('[data-drop-target="true"]').waitFor();
  await dispatch('touchEnd');
  await list.getByRole('status').filter({ hasText: 'Biology moved to position 1 of 2.' }).waitFor();
  assert.deepEqual(await separate.locator('.book-title').allTextContents(), ['Independent reading']);
  await cdp.detach();
});

test('no uncaught errors happened during the whole run', () => {
  assert.deepEqual(pageErrors, []);
});
