// The Dec 13, 2026 improvements: first screen, short tour, page tips, page help, calendar sync.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');
const port = 4762;
const root = 'http://localhost:' + port + '/';
let browser, preview;
const load = (name) => import(path.join(__dirname, '../src', name));
before(async () => {
  preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore', detached: true });
  for (let i = 0; i < 90; i++) { try { if ((await fetch(root)).ok) break; } catch {} await new Promise((resolve) => setTimeout(resolve, 100)); }
  browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
});
after(async () => { await browser?.close(); try { process.kill(-preview.pid); } catch {} });

test('a time away, an exam ahead and a misspelled search are each handled', async () => {
  const away = await load('data/awayRules.ts'), cards = await load('data/flashcardRules.ts'), search = await load('data/searchRules.ts');
  assert.equal(away.daysAway('2026-12-01', '2026-12-13'), 11);
  assert.equal(away.daysAway('2026-12-11', '2026-12-13'), 0);
  assert.equal(cards.daysBeforeExam(10, 4), 3);
  assert.equal(cards.daysBeforeExam(10, null), 10);
  assert.equal(search.didYouMean([{ title: 'Photosynthesis', body: '' }], 'photosynthisis'), 'photosynthesis');
});

test('every page’s “Show me how” opens a lesson that exists', async () => {
  const { PAGE_LESSON_IDS, lessonForPage } = await load('data/pageLessons.ts');
  const { MODULES } = await load('features/academy/lessons.ts');
  const ids = new Set(MODULES.flatMap((module) => module.lessons.map((lesson) => lesson.id)));
  for (const id of PAGE_LESSON_IDS) assert.ok(ids.has(id), id);
  assert.equal(lessonForPage('/calendar/study-plan'), 'study-plan');
});

test('a new student picks a school, starts in one click, and meets each page once', async (t) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  t.after(() => context.close());
  await context.addInitScript((version) => localStorage.setItem('study-forge-agreed', JSON.stringify({ version })), returningStudent.AGREEMENT_VERSION);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(root);
  await page.getByRole('radio', { name: /High school/ }).check();
  await page.getByRole('button', { name: 'Start using it' }).click();
  await page.getByTestId('start-studying').or(page.getByRole('heading', { name: /Start with one/ })).first().waitFor();
  await page.goto(root + '#/calendar/sync');
  await page.getByRole('heading', { name: 'Sync to another calendar', exact: true }).waitFor();
  await page.goto(root + '#/planner');
  const tip = page.getByTestId('page-tip');
  await tip.waitFor();
  await tip.getByRole('button', { name: 'Got it' }).click();
  await page.goto(root + '#/calendar/sync');
  await page.goto(root + '#/planner');
  await page.getByRole('heading', { name: 'Planner', level: 1 }).waitFor();
  assert.equal(await tip.count(), 0);
});

/** Someone who has been here, with one empty course that meets now and one exam tomorrow. */
async function student(t, { width = 1280, full = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 850 }, timezoneId: 'America/New_York', permissions: ['microphone'], serviceWorkers: 'block' });
  t.after(() => context.close());
  if (!full) await context.addInitScript(() => { if (!localStorage.getItem('study-forge-full-course')) localStorage.setItem('study-forge-full-course', 'no'); if (!localStorage.getItem('study-forge-more-details')) localStorage.setItem('study-forge-more-details', 'no'); });
  await returningStudent(context);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.clock.setFixedTime(new Date('2026-12-14T15:20:00Z'));
  await page.goto(root + '#/');
  await page.getByRole('heading', { name: /Start with one/ }).waitFor();
  await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('study-forge');
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction(['courses', 'plannerItems', 'calendarEvents'], 'readwrite');
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => { db.close(); resolve(); };
      const clock = { createdAt: 1, updatedAt: 1 };
      const course = (id, name, position) => tx.objectStore('courses').put({ id, name, color: '#176b72', code: '', term: '', position, status: 'active', statusAt: 1, ...clock });
      course('bio', 'Biology', 0); course('art', 'Art', 1);
      tx.objectStore('plannerItems').put({ id: 'final', title: 'Biology final', dueDate: '2026-12-15', dueTime: '09:00', courseId: 'bio', type: 'Exam', priority: 'Normal', status: 'Not Started', estimateHours: null, points: null, earnedPoints: null, categoryId: null, materialIds: [], details: '', ...clock });
      tx.objectStore('calendarEvents').put({ id: 'now', title: 'Biology', kind: 'Class', startTime: '10:00', endTime: '11:15', location: '', date: '2026-12-14', courseId: 'bio', whatToDo: '', priority: 'Normal', completed: false, seriesId: '', plannerItemId: null, source: 'manual', sourceCalendar: '', hidden: false, ...clock });
    };
  }));
  await page.reload();
  return page;
}

test('two plans at the same time are pointed out, and back to back ones are not', async () => {
  const { clashesInDay } = await import('../src/data/calendarRules.ts');
  const at = (key, startTime, endTime) => ({ key, title: key, startTime, endTime });
  const found = clashesInDay([at('all day', '', ''), at('Biology', '09:00', '10:00'), at('Study', '09:30', '10:30'), at('Art', '10:30', '11:00')]);
  assert.deepEqual([...found], [['Study', 'Biology']]);
});

test('the day before an exam, Today opens its plan', async (t) => {
  const page = await student(t);
  const soon = page.getByTestId('exam-soon');
  await soon.getByRole('heading', { name: 'Exam tomorrow' }).waitFor();
  await soon.getByRole('link', { name: 'Open the exam plan for Biology final' }).click();
  await page.waitForURL(/exams\/cram\?mode=tomorrow&course=bio/);
});

test('a new course shows three ways to start, and every section when asked', async (t) => {
  const page = await student(t);
  await page.goto(root + '#/courses/art');
  const start = page.getByTestId('course-start');
  await start.getByRole('heading', { name: 'Three ways to start' }).waitFor();
  assert.equal(await page.getByRole('navigation', { name: 'In this course' }).count(), 0);
  await start.getByRole('button', { name: 'Show every section' }).click();
  await page.getByRole('navigation', { name: 'In this course' }).waitFor();
  assert.equal(await start.count(), 0);
});

test('a new assignment asks for little, and keeps the rest under More details', async (t) => {
  const page = await student(t);
  await page.goto(root + '#/planner/new?course=art&setup=1');
  await page.getByLabel('Name', { exact: true }).fill('Sketch');
  assert.equal(await page.getByLabel('Details (optional)').isVisible(), false);
  await page.getByText('More details', { exact: true }).click();
  await page.getByLabel('Details (optional)').waitFor();
});

test('recording picks the class meeting now, and can be named and filed while it runs', async (t) => {
  const page = await student(t);
  await page.clock.resume();
  await page.goto(root + '#/record');
  await page.getByTestId('course-guess').getByText('Biology is meeting now').waitFor();
  await page.getByLabel('Course', { exact: true }).selectOption({ label: 'No course' });
  assert.equal(await page.getByTestId('course-guess').count(), 0);
  await page.getByRole('button', { name: 'Start recording' }).click();
  const filing = page.getByRole('region', { name: 'Name and file it' });
  await filing.getByLabel('Course').selectOption({ label: 'Art' });
  await filing.getByText('Saved.').waitFor();
  await filing.getByLabel('Recording name').fill('Color theory');
  await filing.getByLabel('Recording name').blur();
  await page.getByText('Recording: Color theory').waitFor();
  await page.getByRole('button', { name: 'Stop and save' }).click();
  await page.getByText('Color theory').first().waitFor();
});

for (const width of [390, 1280]) {
  test(`a note’s words stay under the cursor while bold shows, at ${width} wide`, async (t) => {
    const page = await student(t, { width });
    await page.goto(root + '#/notes');
    await page.getByRole('button', { name: 'New note' }).click();
    const box = page.locator('textarea.note-body');
    const text = '## Osmosis and the cell\n\n**Water moves** across a *semipermeable* membrane, from where there is less salt to where there is more.\n- one\n- two\n' + 'A longer line that has to wrap around at least once on a phone. '.repeat(30);
    await box.fill(text);
    const layer = page.locator('.live-note-layer');
    assert.equal(await layer.locator('.ln-bold').first().innerText(), 'Water moves');
    const size = await page.evaluate(() => {
      const area = document.querySelector('textarea.note-body'), back = document.querySelector('.live-note-layer');
      const a = area.getBoundingClientRect(), b = back.getBoundingClientRect();
      area.scrollTop = 120;
      return { top: Math.abs(a.top + area.clientTop - b.top), left: Math.abs(a.left + area.clientLeft - b.left), width: area.clientWidth - back.offsetWidth, tall: Math.abs(area.scrollHeight - back.scrollHeight), words: back.textContent.startsWith(area.value) };
    });
    assert.ok(size.top <= 1 && size.left <= 1 && size.width === 0 && size.tall <= 4 && size.words, JSON.stringify(size));
    await page.waitForFunction(() => document.querySelector('.live-note-layer').scrollTop === document.querySelector('textarea.note-body').scrollTop);
  });
}

test('a kept page whose files are gone gets the current one by itself, and says so when it can’t', async (t) => {
  for (const updated of [true, false]) {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    t.after(() => context.close());
    await returningStudent(context);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    let visits = 0;
    await page.route(root, async (route) => {
      const answer = await route.fetch();
      const old = (await answer.text()).replace(/assets\/index-[^"]+\.js/, 'assets/index-GONE.js');
      visits++;
      await route.fulfill(visits === 1 || !updated ? { response: answer, body: old } : { response: answer });
    });
    await page.route('**/assets/index-GONE.js', (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto(root);
    if (updated) await page.getByRole('heading', { name: /Start with one/ }).waitFor();
    else {
      await page.getByText('Study Forge couldn’t open.', { exact: false }).waitFor();
      await page.getByRole('button', { name: 'Try again' }).waitFor();
      assert.equal(visits, 2, 'it looks once and never reloads in a loop');
    }
  }
});

test('every Calendar tab is in view on narrow screens, in two even rows', async (t) => {
  const page = await student(t);
  for (const width of [320, 390, 800]) {
    await page.setViewportSize({ width, height: 818 });
    await page.goto(root + '#/calendar');
    const views = page.getByRole('navigation', { name: 'Calendar views' });
    await views.getByRole('link', { name: 'Study plan' }).waitFor();
    const at = await views.evaluate((bar) => {
      const edge = bar.getBoundingClientRect();
      const tabs = [...bar.querySelectorAll('a')].map((tab) => tab.getBoundingClientRect());
      return { inside: tabs.every((tab) => tab.left >= edge.left && tab.right <= edge.right + 1), rows: new Set(tabs.map((tab) => Math.round(tab.top))).size, fits: bar.scrollWidth <= bar.clientWidth + 1 };
    });
    assert.deepEqual(at, { inside: true, rows: 2, fits: true }, width + ' wide');
  }
});

test('Today leads with a centered greeting, then the button, with flashcards to review close by', async (t) => {
  const page = await student(t);
  await page.evaluate(() => localStorage.setItem('study-forge-today-greeting-name', 'Sam'));
  for (const width of [390, 800, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(root + '#/courses');
    await page.goto(root);
    await page.locator('.daily-greeting-heading').waitFor();
    const at = await page.evaluate(() => {
      const textOf = (selector) => { const range = document.createRange(); range.selectNodeContents(document.querySelector(selector)); const box = range.getBoundingClientRect(); return { middle: box.x + box.width / 2, top: box.top, size: parseFloat(getComputedStyle(document.querySelector(selector)).fontSize) }; };
      const hero = document.querySelector('.today-hero').getBoundingClientRect();
      return { middle: hero.x + hero.width / 2, time: textOf('.daily-greeting-time'), hello: textOf('.daily-greeting-heading'), words: textOf('.daily-greeting-message'),
        button: document.querySelector('.start-button').getBoundingClientRect().top, summary: document.querySelector('[data-testid="day-summary"]').getBoundingClientRect().top,
        wide: document.documentElement.scrollWidth <= innerWidth };
    });
    for (const line of ['time', 'hello', 'words']) assert.ok(Math.abs(at[line].middle - at.middle) <= 3, `${line} is centered at ${width}`);
    assert.ok(at.hello.size >= 24 && at.time.size >= 24, 'the greeting and the clock are large');
    assert.ok(at.button > at.words.top && at.button < at.summary, 'the button comes right after the greeting');
    assert.ok(at.wide, 'nothing runs off the side at ' + width);
  }
});

test('links have no underline, and Settings can bring it back', async (t) => {
  const page = await student(t);
  const line = (locator) => locator.evaluate((link) => getComputedStyle(link).textDecorationLine);
  const policy = () => page.locator('.settings-legal a').first();
  await page.goto(root + '#/settings/appearance');
  await policy().waitFor();
  assert.equal(await line(policy()), 'none');
  await policy().hover();
  assert.equal(await line(policy()), 'none', 'not even when pointed at');
  await page.getByRole('radiogroup', { name: 'Links', exact: true }).locator('label.segment').filter({ hasText: /^Underlined$/ }).click();
  assert.equal(await line(policy()), 'underline');
  await page.reload();
  await policy().waitFor();
  assert.equal(await line(policy()), 'underline', 'the choice is remembered');
});
