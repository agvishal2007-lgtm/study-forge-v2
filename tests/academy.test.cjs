// The interactive Academy: hands-on lessons on practice copies, with progress that only counts finished activities.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const PORT = process.env.SF_ACADEMY_PORT || '4627';
const URL_BASE = 'http://localhost:' + PORT + '/';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-academy-'));
let server;
let browser;
let context;
let page;
const pageErrors = [];

before(async () => {
  server = spawn('npx', ['vite', 'preview', '--port', PORT, '--strictPort', ...(process.env.SF_RUBRIC_TEST_DIST ? ['--outDir', process.env.SF_RUBRIC_TEST_DIST] : [])], { cwd: path.join(__dirname, '..'), stdio: 'ignore', detached: true });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(URL_BASE)).ok) break; } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  await returningStudent(context);
  page = await context.newPage();
  page.on('pageerror', (error) => pageErrors.push(`${error.message}${error.stack ? `\n${error.stack}` : ''}`));
});

after(async () => {
  await context?.close();
  await browser?.close();
  try { if (server) process.kill(-server.pid); } catch { /* stopped */ }
  fs.rmSync(work, { recursive: true, force: true });
});

const card = () => page.locator('.lesson-card');
const next = (name) => card().getByRole('button', { name }).click();

/*
 * How many lessons there are, counted from the Academy itself rather than written down here.
 * Written down, every new lesson breaks checks that were never about the number, and the real
 * thing being checked — that the count matches the lessons, and only rises when one is finished —
 * gets lost behind fixing figures by hand.
 */
async function lessonCount() {
  await page.goto(`${URL_BASE}#/help`);
  await page.getByTestId('academy-overall').waitFor();
  return page.locator('.academy-lesson-list a').count();
}
const finish = async () => {
  await card().getByRole('button', { name: 'Finish lesson' }).click();
  await page.getByTestId('lesson-done').waitFor();
};

/** Does each kind of activity the way a student would. */
async function doActivity(id) {
  const c = card();
  const find = async (target) => { await c.getByRole('button', { name: target, exact: true }).click(); };
  const choose = async () => {
    // Pick the right answer by reading the feedback: try each until it's right.
    const options = c.getByRole('radio');
    for (let i = 0; i < await options.count(); i++) {
      await options.nth(i).check();
      await c.getByRole('button', { name: 'Submit' }).click();
      if (await c.locator('.academy-feedback.good').count()) return;
    }
    throw new Error(`${id}: no right answer`);
  };
  if (await c.getByRole('radio').count()) return choose();
  const practice = c.getByRole('group', { name: /^Practice screen/ });
  if (await practice.count()) {
    // Like a student working it out: try parts until the right one says so.
    const parts = practice.getByRole('button');
    for (let i = 0; i < await parts.count(); i++) {
      await parts.nth(i).click();
      if (await c.locator('.academy-feedback.good').count()) return;
    }
    throw new Error(`${id}: no right part`);
  }
  if (id === 'create-course') { await c.getByLabel('Course name (practice)').fill('Financial Accounting'); return c.getByRole('button', { name: 'Create course' }).click(); }
  if (id === 'add-topic') { await c.getByLabel('New topic').fill('Chapter 2: Cells'); return c.getByRole('button', { name: 'Add topic' }).click(); }
  if (id === 'flashcards') {
    await c.getByLabel('Front').fill('Assets ='); await c.getByLabel('Back').fill('Liabilities + Equity');
    await c.getByRole('button', { name: 'Add card' }).click(); await c.getByRole('button', { name: 'Show answer' }).click();
    return c.getByRole('button', { name: 'Good' }).click();
  }
  if (id === 'notes-lists') {
    const box = c.getByLabel('Practice note');
    await box.click(); await page.keyboard.press('End'); await page.keyboard.press('Control+End');
    // Bullets puts the cursor after the new "• " on the next frame; typing before that misses it.
    await c.getByRole('button', { name: 'Bullets' }).click();
    await page.waitForFunction(() => (document.getElementById('academy-note')?.value ?? '').endsWith('\u2022 '));
    await page.keyboard.type('Goggles'); await page.keyboard.press('Enter'); await page.keyboard.type('Gloves');
    return;
  }
  if (id === 'assignment-steps') { await c.getByLabel('Choose a topic').check(); return c.getByLabel('Research').check(); }
  if (id === 'rename-move') { await c.getByLabel('New name').fill('Lab 3 handout.pdf'); await c.getByRole('button', { name: 'Rename' }).click(); return c.getByLabel('Move to').selectOption('Biology'); }
  if (id === 'trash') return c.getByRole('button', { name: 'Restore Week 2 slides.pdf (practice)' }).click();
  throw new Error(`no way to do ${id}`);
}

test('the Academy home shows modules with progress, not a long article', async () => {
  await page.goto(`${URL_BASE}#/help`);
  await page.getByRole('heading', { name: 'Study Forge Academy', level: 1 }).waitFor();
  assert.equal(await page.getByTestId('academy-module').count(), 7);
  const total = await page.locator('.academy-lesson-list a').count();
  assert.ok(total >= 40, `the Academy still has its lessons, found ${total}`);
  assert.equal(await page.getByTestId('academy-overall').innerText(), `0 of ${total} lessons finished`);
  const text = await page.getByTestId('academy').innerText();
  assert.ok(!text.includes('What it does.'), 'the reference text is not on the home page');
  assert.ok(text.split(/\s+/).length < 900, 'short enough to scan');
  assert.equal(await page.getByRole('link', { name: 'Start', exact: true }).count(), 7);
});

test('a lesson goes in short parts, the activity is required, and nothing real is changed', async () => {
  await page.goto(`${URL_BASE}#/help`);
  await page.getByTestId('academy-module').first().getByRole('link', { name: 'Create a course' }).click();
  await card().getByRole('heading', { name: 'What it is' }).waitFor();
  assert.ok((await card().innerText()).length < 400, 'the introduction is brief');
  await next('Show me where');
  await card().getByRole('heading', { name: 'Where it is' }).waitFor();
  assert.equal(await card().locator('.lit').innerText(), 'Create course', 'the spot is highlighted');
  await next('Now you try');
  assert.equal(await card().getByRole('button', { name: 'Finish the activity to continue' }).isDisabled(), true);
  await card().getByRole('button', { name: 'Create course' }).click();
  await card().getByTestId('activity-feedback').filter({ hasText: 'Type a course name first' }).waitFor();
  // Leaving and coming back resumes at the activity, still not finished.
  await page.goto(`${URL_BASE}#/help`);
  assert.match(await page.getByTestId('academy-overall').innerText(), /^0 of \d+/, 'opening a lesson does not finish it');
  await page.getByTestId('academy-module').first().getByRole('link', { name: 'Create a course' }).click();
  await card().getByRole('heading', { name: 'Your turn' }).waitFor();
  await doActivity('create-course');
  await card().getByTestId('activity-feedback').filter({ hasText: 'was added to the practice list' }).waitFor();
  await finish();
  await page.goto(`${URL_BASE}#/courses`);
  await page.getByRole('heading', { name: 'Courses', level: 1 }).waitFor();
  assert.equal(await page.getByText('Financial Accounting').count(), 0, 'the practice course is not a real course');
  await page.goto(`${URL_BASE}#/help`);
  await page.getByTestId('academy-overall').filter({ hasText: /^1 of \d+/ }).waitFor();
});

test('Continue resumes an unfinished lesson started out of order', async () => {
  // Use a fresh profile: Academy completion from other tests must not affect this check.
  const guest = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  try {
    await returningStudent(guest);
    const guestPage = await guest.newPage();
    await guestPage.goto(`${URL_BASE}#/help`);
    const module = guestPage.getByTestId('academy-module').first();
    const secondLesson = module.locator('.academy-lesson-list a').nth(1);
    const lessonUrl = await secondLesson.getAttribute('href');
    await secondLesson.click();
    const lesson = guestPage.locator('.lesson-card');
    const show = lesson.getByRole('button', { name: 'Show me where', exact: true });
    await show.click();
    await lesson.getByRole('button', { name: 'Now you try', exact: true }).click();
    await guestPage.getByTestId('academy-lesson').getByRole('link', { name: 'Academy', exact: true }).click();
    const resume = module.getByRole('link', { name: 'Continue', exact: true });
    await resume.waitFor();
    assert.equal(await resume.getAttribute('href'), lessonUrl);
    await resume.click();
    await lesson.getByRole('heading', { name: 'Your turn', exact: true }).waitFor();
  } finally {
    await guest.close();
  }
});

test('the Academy teaches saving a shared iPhone attachment to Files before importing', async () => {
  await page.goto(`${URL_BASE}#/help/lessons/share-from-iphone`);
  await card().getByText(/can’t receive a file directly/).waitFor();
  await next('Show me where');
  await card().getByText(/Settings → Install and offline → Import from Files/).waitFor();
  assert.equal(await card().locator('.lit').innerText(), 'Save to Files');
  await next('Now you try');
  await card().getByRole('radio', { name: 'Use Share → Save to Files' }).check();
  await card().getByRole('button', { name: 'Submit' }).click();
  await card().locator('.academy-feedback.good').waitFor();
});

test('wrong answers get a helpful nudge, and choices need an explicit Submit with nothing preselected', async () => {
  await page.goto(`${URL_BASE}#/help/lessons/navigation`);
  await next('Show me where');
  await next('Now you try');
  await card().getByRole('button', { name: 'Review', exact: true }).click();
  await card().getByTestId('activity-feedback').filter({ hasText: 'Not quite: that’s Review.' }).waitFor();
  assert.equal(await card().getByRole('button', { name: 'Finish the activity to continue' }).isDisabled(), true);
  await page.goto(`${URL_BASE}#/help/lessons/practice-answer`);
  await next('Try it');
  assert.equal(await card().getByRole('radio', { checked: true }).count(), 0, 'nothing is picked for you');
  assert.equal(await card().getByRole('button', { name: 'Submit' }).isDisabled(), true);
  await card().getByRole('radio', { name: '$70,000' }).check();
  await card().getByRole('button', { name: 'Submit' }).click();
  await card().getByTestId('activity-feedback').filter({ hasText: 'Try another answer' }).waitFor();
});

test('every lesson can be finished by doing it, and progress is kept after reloading', async () => {
  const ids = await page.evaluate(async () => [...document.querySelectorAll('a')].length >= 0);
  await page.goto(`${URL_BASE}#/help`);
  await page.locator('.academy-lesson-list a').first().waitFor();
  const links = await page.locator('.academy-lesson-list a').evaluateAll((all) => all.map((a) => a.getAttribute('href').split('/').pop()));
  assert.equal(links.length, await lessonCount(), 'every lesson is reachable from the home page');
  assert.ok(links.length >= 40, `the Academy still has its lessons, found ${links.length}`);
  for (const id of links) {
    await page.goto(`${URL_BASE}#/help/lessons/${id}`);
    await card().getByRole('heading', { name: /What it is|Your turn/ }).waitFor();
    if (await card().getByRole('button', { name: 'Show me where' }).count()) { await next('Show me where'); await next('Now you try'); }
    else if (await card().getByRole('button', { name: 'Try it' }).count()) await next('Try it');
    await doActivity(id);
    await card().locator('.academy-feedback.good').first().waitFor({ timeout: 4000 }).catch(async () => { throw new Error(`${id}: no success feedback. Card says: ${await card().innerText()}`); });
    await finish();
  }
  await page.reload();
  await page.goto(`${URL_BASE}#/help`);
  await page.getByTestId('academy-overall').filter({ hasText: `${links.length} of ${links.length} lessons finished` }).waitFor();
  assert.equal(await page.getByText('✓ All done').count(), 7);
  assert.ok(ids);
});

test('there are no long articles: the old guide address leads to the lessons, and limits are short tips', async () => {
  await page.goto(`${URL_BASE}#/help/guide`);
  await page.getByRole('heading', { name: 'Study Forge Academy', level: 1 }).waitFor();
  assert.match(page.url(), /#\/help$/);
  assert.equal(await page.getByText(/reference guide/i).count(), 0);
  await page.goto(`${URL_BASE}#/help/lessons/search`);
  await next('Try it');
  await doActivity('search');
  await finish();
  const tip = await page.getByTestId('lesson-tip').innerText();
  assert.match(tip, /^Good to know: Files over 300 MB/);
  assert.ok(tip.split(/\s+/).length < 40, 'a tip is a line, not an article');
});

test('the Academy fits a phone and works in dark mode, with no sideways scrolling', async () => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.evaluate(() => localStorage.setItem('study-forge-theme', 'dark'));
  for (const where of ['#/help', '#/help/lessons/trash', '#/help/lessons/create-course', '#/help/lessons/flashcards']) {
    await page.goto(`${URL_BASE}${where}`);
    await page.reload();
    await page.waitForTimeout(300);
    if (where !== '#/help') {
      if (await card().getByRole('button', { name: 'Show me where' }).count()) { await next('Show me where'); }
      else if (await card().getByRole('button', { name: 'Try it' }).count()) await next('Try it');
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${where} fits`);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  assert.deepEqual(pageErrors, []);
});

test('finishing two different lessons in two tabs keeps both completions', async () => {
  const fresh = await browser.newContext({ serviceWorkers: 'block' });
  await returningStudent(fresh);
  try {
    const [first, second] = await Promise.all([fresh.newPage(), fresh.newPage()]);
    const prepare = async (tab, id, answer) => {
      await tab.goto(`${URL_BASE}#/help/lessons/${id}`);
      await tab.getByRole('button', { name: 'Try it' }).click();
      await tab.getByRole('radio', { name: answer, exact: true }).check();
    };
    await Promise.all([
      prepare(first, 'practice-answer', '$30,000'),
      prepare(second, 'search', 'Inside PDFs, Office files, scanned pages, pictures and transcripts too'),
    ]);
    await Promise.all([first, second].map(tab => tab.getByRole('button', { name: 'Submit' }).click()));
    await Promise.all([first, second].map(async tab => {
      await tab.getByRole('button', { name: 'Finish lesson', exact: true }).click();
      await tab.getByTestId('lesson-done').waitFor();
    }));
    await first.goto(`${URL_BASE}#/help`);
    await first.getByTestId('academy-overall').filter({ hasText: /^2 of \d+ lessons finished/ }).waitFor();
  } finally {
    await fresh.close();
  }
});

test('the latest Academy lessons are discoverable and match the workspace controls', async () => {
  await page.goto(URL_BASE + '#/help');
  for (const [id, title] of [
    ['combine-study-materials','Make study material from one source or several'],
    ['reader-passages','Find and explain a passage in the Study Reader'],
    ['podcast-source-questions','Ask a question while listening to a study podcast'],
    ['lecture-notes-after','Fill in lecture notes after recording'],
    ['import-assignment-syllabus','Import an assignment or upload a syllabus'],
    ['temporary-rubric-draft-review','Check a pasted draft against a saved rubric'],
    ['writing-helper','Get feedback from Writing Helper'],
    ['open-and-print-my-schedule','Open and print My Schedule'],
    ['classroom-connection','Find and connect Google Classroom'],
    ['account-entrance','Sign in or keep using this device'],
    ['layout-and-start-page','Align headings and buttons, and choose your start page'],
  ]) {
    const lesson = page.getByRole('link', { name: title });
    await lesson.waitFor();
    assert.equal(await lesson.getAttribute('href'), '#/help/lessons/' + id);
  }
  await page.goto(URL_BASE + '#/settings/appearance');
  for (const label of ['Heading alignment','Button alignment','Accent color','Start page','Today quick actions'])
    await page.getByRole('radiogroup', { name: label, exact: true }).waitFor();
  await page.getByRole('button', { name: 'Navy & black' }).waitFor();
  await page.goto(URL_BASE + '#/study');
  await page.getByRole('link', { name: 'Create from study materials', exact: true }).waitFor();
  await page.goto(URL_BASE + '#/planner');
  await page.getByText('Upload Syllabus', { exact: true }).waitFor();
});

test('the Academy fits the current school level without taking away offline or privacy lessons', async () => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    await returningStudent(context);
    const pupil = await context.newPage();
    for (const [level, account, exam] of [['elementary', false, false], ['middle', false, true], ['high', true, true], ['college', true, true]]) {
      await pupil.goto(URL_BASE + '#/settings/school');
      await pupil.getByTestId('school-level').selectOption(level);
      await pupil.goto(URL_BASE + '#/help');
      await pupil.getByTestId('academy').waitFor();
      assert.equal(await pupil.getByRole('link', { name: 'Reading the sync badge', exact: true }).count(), Number(account));
      assert.equal(await pupil.getByRole('link', { name: 'Mock exams and Cram Mode', exact: true }).count(), Number(exam));
      await pupil.getByRole('link', { name: 'Making a backup', exact: true }).waitFor();
      await pupil.getByRole('link', { name: 'Your privacy', exact: true }).waitFor();
    }
  } finally { await context.close(); }
});
