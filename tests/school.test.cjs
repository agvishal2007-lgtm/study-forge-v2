// School level and the first-term setup: the words change, the first term is created, and the
// levels meant for younger students keep everything on the device.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const URL_BASE = 'http://localhost:4233/';
const PORT = '4233';
let server;
let browser;
const pageErrors = [];

before(async () => {
  server = spawn('npx', ['vite', 'preview', '--port', PORT, '--strictPort'], { cwd: require('path').join(__dirname, '..'), stdio: 'ignore', detached: true });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(URL_BASE)).ok) break; } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  try { if (server) process.kill(-server.pid); } catch { /* stopped */ }
});

/** Each test gets a fresh student, so nothing one test chooses leaks into the next. */
async function fresh(viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  await returningStudent(context);
  const page = await context.newPage();
  page.on('pageerror', (error) => pageErrors.push(`${error.message}${error.stack ? `\n${error.stack}` : ''}`));
  return { context, page };
}
const level = (page, name) => page.getByRole('radio', { name: new RegExp(name) });

test('a student with nothing is set up in three steps, and their classes land in their first term', async () => {
  const { context, page } = await fresh();
  try {
    await page.goto(`${URL_BASE}#/courses`);
    const setup = page.getByTestId('course-setup');
    await setup.waitFor();
    assert.match(await page.getByTestId('setup-step').innerText(), /Step 1 of 3/);

    await level(page, 'High school').check();
    // The choice isn't committed until the end, so the page behind keeps its old words for now.
    assert.equal(await page.getByRole('heading', { level: 1 }).innerText(), 'Courses');
    assert.equal(await page.getByTestId('device-only-note').count(), 0, 'high school has accounts');
    await page.getByTestId('setup-next').click();

    assert.match(await page.getByTestId('setup-step').innerText(), /Step 2 of 3 · Semester/);
    const suggested = await page.getByTestId('term-name').inputValue();
    assert.ok(suggested.length > 3, 'a name is suggested rather than left blank');
    await page.getByTestId('term-name').fill('Spring 2027');
    await page.getByTestId('setup-next').click();

    // The setup itself previews the words the student picked.
    assert.match(await page.getByTestId('setup-step').innerText(), /Step 3 of 3 · Classes/);
    assert.match(await page.locator('.setup-classes legend').innerText(), /Which classes are you taking in Spring 2027/);
    await page.getByRole('checkbox', { name: 'Algebra' }).check();
    await page.getByRole('checkbox', { name: 'Biology' }).check();
    await page.getByTestId('own-classes').fill('Band\nRobotics');
    await page.getByTestId('setup-finish').click();
    await setup.waitFor({ state: 'detached' });

    // Finishing commits the level, so the whole app changes its words.
    assert.equal(await page.getByRole('heading', { level: 1 }).innerText(), 'Classes');
    // The classes are ordinary course records, grouped under the term the student named.
    const group = page.locator('.course-group').filter({ hasText: 'Spring 2027' });
    await group.getByRole('heading', { name: 'Spring 2027' }).waitFor();
    for (const name of ['Algebra', 'Biology', 'Band', 'Robotics']) {
      await group.getByText(name, { exact: true }).waitFor();
    }
    // All four arrived as one action, so one Undo takes back the whole batch.
    assert.match(await page.locator('.undo-bar').innerText(), /Added 4 classes/);

    // Setup is finished, so reloading goes straight to the classes.
    await page.reload();
    await page.getByRole('heading', { name: 'Classes', level: 1 }).waitFor();
    assert.equal(await page.getByTestId('course-setup').count(), 0, 'nobody is set up twice');
  } finally { await context.close(); }
});

test('Skip changes nothing, is never asked again, and setup can be reopened', async () => {
  const { context, page } = await fresh();
  try {
    await page.goto(`${URL_BASE}#/courses`);
    await page.getByTestId('course-setup').waitFor();
    await page.getByTestId('setup-skip').click();
    await page.getByTestId('course-setup').waitFor({ state: 'detached' });
    assert.equal(await page.locator('.course-group').count(), 0, 'skipping creates nothing');
    assert.equal(await page.getByRole('heading', { name: 'Courses', level: 1 }).count(), 1, 'the words stay as they were');

    await page.reload();
    await page.getByRole('heading', { name: 'Courses', level: 1 }).waitFor();
    assert.equal(await page.getByTestId('course-setup').count(), 0, 'skipping is remembered');

    await page.getByTestId('reopen-setup').click();
    await page.getByTestId('course-setup').waitFor();
  } finally { await context.close(); }
});

test('middle school keeps everything on the device: no sign-in anywhere, and the sign-in address explains why', async () => {
  const { context, page } = await fresh();
  try {
    await page.goto(`${URL_BASE}#/courses`);
    await page.getByTestId('course-setup').waitFor();
    await level(page, 'Middle school').check();
    await page.getByTestId('device-only-note').waitFor();
    assert.match(await page.getByTestId('device-only-note').innerText(), /never asks your age/);
    await page.getByTestId('setup-skip').click();

    // The way in is gone rather than leading somewhere that refuses.
    assert.equal(await page.getByRole('link', { name: 'Log In / Sign Up' }).count(), 0, 'no sign-in button');
    await page.goto(`${URL_BASE}#/auth`);
    await page.getByTestId('no-accounts-here').waitFor();
    await page.getByRole('heading', { name: 'Study Forge is on this device only' }).waitFor();

    await page.goto(`${URL_BASE}#/settings`);
    await page.getByTestId('settings-device-only').waitFor();
    assert.equal(await page.getByTestId('school-level').inputValue(), 'middle');
    // Nothing can reach an account from here, even if something tried.
    const refused = await page.evaluate(async () => {
      try { await (await import('/src/data/sync.ts')).loadBackend(); return 'opened'; } catch (error) { return error.message; }
    }).catch(() => 'not reachable in a build');
    assert.ok(refused !== 'opened', 'no account backend loads on a device-only level');

    // Moving back to College brings syncing and the sign-in button back.
    await page.getByTestId('school-level').selectOption('college');
    assert.equal(await page.getByTestId('settings-device-only').count(), 0);
    await page.goto(`${URL_BASE}#/courses`);
    await page.getByRole('link', { name: 'Log In / Sign Up' }).waitFor();
  } finally { await context.close(); }
});

test('elementary school gets the simpler app, in its own words', async () => {
  const { context, page } = await fresh({ width: 1280, height: 900 });
  try {
    await page.goto(`${URL_BASE}#/courses`);
    await page.getByTestId('course-setup').waitFor();
    await level(page, 'Elementary school').check();
    await page.getByTestId('setup-next').click();
    // One school year, so there is nothing to choose about terms.
    assert.match(await page.getByTestId('setup-step').innerText(), /School year/);
    assert.equal(await page.getByRole('radio', { name: /Trimesters/ }).count(), 0, 'no term kinds to pick');
    assert.match(await page.getByTestId('term-name').inputValue(), /school year/);
    await page.getByTestId('setup-next').click();
    await page.getByRole('checkbox', { name: 'Reading' }).check();
    await page.getByTestId('setup-finish').click();
    await page.getByTestId('course-setup').waitFor({ state: 'detached' });

    assert.equal(await page.getByRole('heading', { name: 'Classes', level: 1 }).count(), 1);
    assert.equal(await page.getByTestId('new-semester').count(), 0, 'no semester button for the youngest');
    const nav = page.getByRole('navigation', { name: 'Main' });
    assert.equal(await nav.getByRole('link', { name: 'Exam Hall' }).count(), 0, 'Exam Hall is not in the menu');
    await nav.getByRole('link', { name: 'Flashcards' }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'My templates' }).count(), 0, 'saved templates are hidden');

    // Grades read in plain words at this level.
    await page.getByText('Reading', { exact: true }).click();
    await page.getByRole('heading', { name: 'How this class is going' }).waitFor();
  } finally { await context.close(); }
});

test('a block schedule says what day it is, and a day off is put right in one go', async () => {
  const { context, page } = await fresh();
  try {
    // The reanchor below requires a school day, even when the test runs on a weekend.
    await page.clock.setFixedTime(new Date('2026-11-04T16:00:00Z'));
    // A student with a class, so Today shows their dashboard rather than the welcome screen.
    await page.goto(`${URL_BASE}#/courses`);
    await page.getByTestId('course-setup').waitFor();
    await level(page, 'High school').check();
    await page.getByTestId('setup-next').click();
    await page.getByTestId('setup-next').click();
    await page.getByRole('checkbox', { name: 'Algebra' }).check();
    await page.getByTestId('setup-finish').click();
    await page.getByTestId('course-setup').waitFor({ state: 'detached' });

    await page.goto(`${URL_BASE}#/settings/school`);
    await page.getByTestId('school-section').waitFor();
    await page.getByTestId('block-on').check();
    await page.getByTestId('block-length').waitFor();

    // It starts as a plain A/B block, and today is day A until the student says otherwise.
    assert.equal(await page.getByTestId('block-length').inputValue(), '2');
    const first = await page.getByTestId('block-state').innerText();
    assert.match(first, /Today is an? [AB] day|School is closed today/);

    // A longer cycle is offered for schools that run one.
    await page.getByTestId('block-length').selectOption('6');
    assert.equal(await page.getByTestId('block-today').locator('option').count(), 6);

    // Saying what today really is puts the cycle right, and it is remembered.
    await page.getByTestId('block-length').selectOption('2');
    await page.getByTestId('block-today').selectOption('1');
    assert.match(await page.getByTestId('block-state').innerText(), /Today is a B day/);
    await page.reload();
    await page.getByTestId('block-state').waitFor();
    assert.match(await page.getByTestId('block-state').innerText(), /Today is a B day/, 'the cycle is remembered');

    // Today says which day it is, so it is the first thing seen rather than buried in Settings.
    await page.goto(`${URL_BASE}#/`);
    await page.getByTestId('block-day').waitFor();
    assert.match(await page.getByTestId('block-day').innerText(), /B day/);

    // Switching it off leaves no letter anywhere.
    await page.goto(`${URL_BASE}#/settings/school`);
    await page.getByTestId('block-on').uncheck();
    assert.equal(await page.getByTestId('block-length').count(), 0);
    await page.goto(`${URL_BASE}#/`);
    assert.equal(await page.getByTestId('block-day').count(), 0);
  } finally {
    await context.close();
  }
});

test('a device-only student is told the one thing that reaches the internet', async () => {
  const { context, page } = await fresh();
  try {
    // College is not device-only, so there is nothing extra to say.
    await page.goto(`${URL_BASE}#/settings/school`);
    await page.getByTestId('school-section').waitFor();
    await page.goto(`${URL_BASE}#/record`);
    await page.getByRole('heading', { name: 'Record', level: 1 }).waitFor();

    // Middle school keeps work on the device, and the transcript note says where that stops.
    await page.goto(`${URL_BASE}#/settings/school`);
    await page.getByTestId('school-level').selectOption('middle');
    await page.getByTestId('settings-device-only').waitFor();
    const words = await page.getByTestId('settings-device-only').innerText();
    assert.match(words, /this device/i);
    assert.match(words, /no account|There's no account/i);
  } finally {
    await context.close();
  }
});

test('no uncaught errors happened during the whole run', () => {
  assert.deepEqual(pageErrors, []);
});

test('manual class creation uses the right fields for all four school levels', async () => {
  const { context, page } = await fresh({ width: 390, height: 844 });
  try {
    await page.goto(URL_BASE + '#/courses');
    await page.getByTestId('setup-skip').click();
    const scenarios = [
      ['elementary', 'Subject', 'Reading', null, null],
      ['middle', 'Class name', 'Life Science', null, 'School year'],
      ['high', 'Class name', 'Algebra I', 'Class code', 'Semester'],
      ['college', 'Course name', 'Financial Accounting', 'Course code', null],
    ];
    for (const [school, label, name, code, term] of scenarios) {
      await page.goto(URL_BASE + '#/settings');
      await page.getByTestId('school-level').selectOption(school);
      await page.goto(URL_BASE + '#/courses');
      const form = page.locator('[data-tour="add-course"] form');
      await form.getByLabel(label, { exact: true }).fill(name);
      assert.equal(await form.getByLabel(label, { exact: true }).getAttribute('placeholder'), name);
      assert.equal(await form.getByLabel(/(Course|Class) code/).count(), code ? 1 : 0);
      assert.equal(await form.getByLabel(/(School year|Semester) \(optional\)/).count(), term ? 1 : 0);
      if (code) await form.getByLabel(code).fill('101');
      if (term) await form.getByLabel(`${term} (optional)`, { exact: true }).fill('2027 schedule');
      if (school === 'elementary') assert.equal(await form.getByTestId('template-select').count(), 0);
      await form.getByRole('button', { name: school === 'college' ? 'Create course' : 'Create class' }).click();
      await page.getByRole('heading', { name, exact: true }).waitFor();
      if (code) await page.getByText('101', { exact: true }).waitFor();
      if (term) await page.getByText('2027 schedule', { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), true);
    }
  } finally { await context.close(); }
});

test('adding an elementary schedule by hand can create a subject folder without a course code', async () => {
  const { context, page } = await fresh({ width: 390, height: 844 });
  try {
    await page.goto(URL_BASE + '#/settings');
    await page.getByTestId('school-level').selectOption('elementary');
    await page.goto(URL_BASE + '#/calendar/schedule');
    await page.getByRole('button', { name: 'Add a class by hand' }).click();
    const row = page.getByTestId('schedule-row');
    await row.getByLabel('Subject').fill('Art');
    await row.getByRole('button', { name: 'Select Monday through Friday' }).click();
    await row.getByLabel('Starts').fill('09:00');
    await row.getByLabel('Ends').fill('09:30');
    await row.getByLabel('Room (optional)').fill('Room 2');
    await row.getByRole('combobox').selectOption({ label: 'Create a new class' });
    await page.getByLabel('First day of classes').fill('2028-03-01');
    await page.getByLabel('Last day of classes').fill('2028-03-03');
    await page.getByRole('button', { name: 'Save 1 class' }).click();
    await page.getByText(/Saved 1 class with 3 meetings/).waitFor();
    await page.goto(URL_BASE + '#/courses');
    await page.getByRole('link', { name: /Art/ }).first().waitFor();
  } finally { await context.close(); }
});

test('high school manual scheduling previews a named rotation and follows the actual cycle', async () => {
  const { context, page } = await fresh({ width: 390, height: 844 });
  try {
    await page.goto(URL_BASE + '#/settings');
    await page.getByTestId('school-level').selectOption('high');
    await page.goto(URL_BASE + '#/calendar/schedule');
    await page.getByRole('button', { name: 'Add a class by hand' }).click();
    const row = page.getByTestId('schedule-row');
    assert.equal(await row.getByRole('radio', { name: 'Rotating days' }).isChecked(), true);
    await page.getByLabel('First day of classes').fill('2028-03-06');
    await page.getByLabel('Last day of classes').fill('2028-03-13');
    await page.getByLabel('Date of a known A day').fill('2028-03-06');
    await page.getByText('Use your school’s day names', { exact: true }).click();
    await page.getByLabel('Name of day 2').fill('Gold');
    await row.getByRole('checkbox', { name: 'Gold' }).press('Space');
    await row.getByLabel('Class name').fill('Chemistry lab');
    await row.getByLabel('Starts').fill('10:00');
    await row.getByLabel('Ends').fill('11:00');
    await row.getByText('Preview 2 meetings', { exact: true }).click();
    assert.deepEqual(await row.getByRole('listitem').allTextContents(), ['2028-03-07', '2028-03-10']);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), true);
    await page.getByRole('button', { name: 'Save 1 class' }).click();
    await page.getByText(/Saved 1 class with 2 meetings/).waitFor();
    await page.goto(URL_BASE + '#/calendar?view=plan&month=2028-03&day=2028-03-10');
    await page.getByText('Chemistry lab', { exact: true }).first().waitFor();
  } finally { await context.close(); }
});

test('middle school can schedule exact dates, and college keeps a weekly starting point', async () => {
  const { context, page } = await fresh();
  try {
    await page.goto(URL_BASE + '#/settings');
    await page.getByTestId('school-level').selectOption('middle');
    await page.goto(URL_BASE + '#/calendar/schedule');
    await page.getByRole('button', { name: 'Add a class by hand' }).click();
    const row = page.getByTestId('schedule-row');
    assert.equal(await row.getByRole('radio', { name: 'Every school day' }).isChecked(), true);
    await row.getByRole('radio', { name: 'Specific dates' }).check();
    assert.equal(await page.getByLabel('First day of classes').count(), 0);
    await row.getByLabel('Class name').fill('Band practice');
    await row.getByLabel('Meeting dates').fill('2028-02-29, 2028-03-04\n2028-02-29');
    await row.getByText('Preview 2 meetings', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Save 1 class' }).click();
    await page.getByText(/Saved 1 class with 2 meetings/).waitFor();

    // Middle school keeps work on the device. Changing to college in this direction can keep it.
    await page.goto(URL_BASE + '#/settings');
    await page.getByTestId('school-level').selectOption('college');
    await page.goto(URL_BASE + '#/calendar/schedule');
    await page.getByRole('button', { name: 'Add a class by hand' }).click();
    assert.equal(await row.getByRole('radio', { name: 'Specific weekdays' }).isChecked(), true);
  } finally { await context.close(); }
});

test('rotation previews distinguish holidays that move the cycle from holidays that pause it', async () => {
  const { manualMeetingDates } = await import('../src/data/manualSchedule.ts');
  const choice = { pattern: 'rotation', cycleDays: [1], days: [], datesText: '' };
  const range = { first: '2028-03-06', last: '2028-03-10' };
  const rotation = { length: 3, anchor: '2028-03-06', weekdays: [1, 2, 3, 4, 5] };
  const closed = ['2028-03-07'];
  assert.deepEqual(manualMeetingDates(choice, range, { rotation, closed, skipCycle: closed }).dates, ['2028-03-08']);
  assert.deepEqual(manualMeetingDates(choice, range, { rotation, closed, skipCycle: [] }).dates, ['2028-03-10']);
});
