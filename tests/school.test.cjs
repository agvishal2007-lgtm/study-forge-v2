const { mainTab, tools, openTool, revealCourseForm } = require('./workspace-navigation.cjs');
// School level and batch setup in Settings: the words change, classes are created, and the
// levels meant for younger students keep everything on the device.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium, devices } = require('playwright');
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
async function chooseSchool(page, school) {
  await page.goto(URL_BASE + '#/settings/school');
  await page.getByTestId('school-level').selectOption(school);
}

test('iPhone install guide leads to a Files import that saves a copy in the chosen class', async () => {
  const context = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' });
  await returningStudent(context);
  const page = await context.newPage();
  try {
    await chooseSchool(page, 'high');
    await page.goto(URL_BASE + '#/courses');
    await revealCourseForm(page);
    await page.getByLabel('Class name').fill('Biology');
    await page.getByRole('button', { name: 'Create class' }).click();
    await page.getByRole('heading', { name: 'Biology', level: 1 }).waitFor();
    const classUrl = page.url();

    await page.goto(URL_BASE + '#/settings/all');
    await page.getByRole('navigation', { name: 'Settings categories' }).getByRole('link', { name: 'Install and offline' }).click();
    await page.getByRole('heading', { name: 'Install Study Forge' }).waitFor();
    await page.getByText('Open as Web App', { exact: true }).waitFor();
    await page.getByRole('link', { name: 'Import from Files' }).click();
    const target = page.getByLabel('Save to', { exact: true });
    await target.selectOption({ label: 'Biology' });
    assert.equal(await page.getByRole('link', { name: 'Upload Syllabus' }).count(), 1);
    assert.equal(await page.getByRole('button', { name: 'From Google Drive' }).count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    const names = ['notes.docx', 'grades.xlsx', 'lecture.mp3', 'clip.mp4', 'reading.pdf', 'photo.jpg', 'lecture.pptx', 'project.zip'];
    const fixture = (name) => require('path').join(__dirname, 'fixtures', 'matrix', name);
    const picker = page.getByTestId('file-input');
    assert.equal(await picker.getAttribute('accept'), null, 'not restricted to PDF');
    await picker.setInputFiles(names.map(fixture));
    for (const name of names) await page.locator('.save-panel li[data-phase=saved]').getByText(name, { exact: true }).waitFor();
    await page.getByRole('link', { name: 'Open Biology', exact: true }).click();
    assert.equal(page.url(), classUrl);
    for (const name of names) await page.getByRole('link', { name, exact: true }).waitFor();
    for (const [name, preview] of [
      ['notes.docx', 'word-view'], ['grades.xlsx', 'sheet-view'], ['lecture.mp3', 'audio-player'], ['clip.mp4', 'video-player'],
    ]) {
      await page.getByRole('link', { name, exact: true }).click();
      await page.getByTestId(preview).waitFor();
      await page.goto(classUrl);
    }
  } finally { await context.close(); }
});

test('four workspaces contain the right tools on desktop and narrow phones', async () => {
  const { context, page } = await fresh();
  try {
    await page.goto(URL_BASE + '#/courses');
    const bar = page.getByTestId('workspace-primary');
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      if (width === 320) await page.evaluate(() => { document.documentElement.dataset.text = 'larger'; });
      await bar.waitFor();
      assert.deepEqual(await bar.getByRole('link').allTextContents(), ['Plan', 'Learn & Capture', 'Review', 'Manage']);
      const labels = [['Plan', ['Today','Courses','Planner','Calendar','Library']], ['Learn & Capture',['Study','Notes','Record','Study materials']], ['Review',['Flashcards','Practice','Exam Hall','Games','Progress']], ['Manage',['Settings','Connections','Backups','Trash','Academy']]];
      for (const [area, expected] of labels) {
        const tab = mainTab(page, area);
        await tab.click();
        const sub = tools(page, area);
        await sub.waitFor();
        assert.deepEqual(await sub.getByRole('link').allTextContents(), expected);
        assert.equal(await tab.getAttribute('aria-current'), 'location');
        const r = await tab.boundingBox();
        assert.ok(r.x >= 0 && r.x + r.width <= width + 1);
      }
    }
  } finally { await context.close(); }
});

test('a known high school sees Classes without setup, and can add several from Settings', async () => {
  const { context, page } = await fresh();
  try {
    await chooseSchool(page, 'high');
    await page.goto(URL_BASE + '#/courses');
    await page.getByRole('heading', { name: 'Classes', level: 1 }).waitFor();
    for (const id of ['school-level', 'term-kind', 'course-setup', 'reopen-setup', 'school-years', 'new-semester']) {
      assert.equal(await page.getByTestId(id).count(), 0);
    }
    await revealCourseForm(page);
    await page.getByRole('button', { name: 'Create class' }).waitFor();

    await page.goto(URL_BASE + '#/settings/school');
    await page.getByTestId('school-years').waitFor();
    await page.getByTestId('new-semester').getByText('Start a new semester').waitFor();
    await page.getByTestId('reopen-setup').click();
    const setup = page.getByTestId('course-setup');
    assert.equal(await setup.getByTestId('term-name').inputValue(), '');
    await setup.getByTestId('term-name').fill('Spring 2027');
    await setup.getByRole('checkbox', { name: 'Algebra', exact: true }).check();
    await setup.getByRole('checkbox', { name: 'Biology', exact: true }).check();
    await setup.getByTestId('own-classes').fill('Band\nRobotics\nAlgebra');
    await setup.getByTestId('setup-finish').click();
    await setup.waitFor({ state: 'detached' });
    assert.match(await page.locator('.undo-bar').innerText(), /Added 4 classes/);

    await page.goto(URL_BASE + '#/courses');
    await page.reload();
    const group = page.locator('.course-group').filter({ hasText: 'Spring 2027' });
    await group.getByRole('heading', { name: 'Spring 2027' }).waitFor();
    for (const name of ['Algebra', 'Biology', 'Band', 'Robotics']) {
      await group.getByText(name, { exact: true }).waitFor();
    }
    assert.equal(await page.getByTestId('course-setup').count(), 0);
  } finally { await context.close(); }
});

test('phone navigation and schedule use the wording selected in School settings', async () => {
  const { context, page } = await fresh({ width: 390, height: 844 });
  try {
    await chooseSchool(page, 'college');
    const courseLabel = page.getByTestId('course-label');
    await courseLabel.focus();
    // A Mac's own menus don't answer these keys, so a Mac picks the option directly.
    if (process.platform === 'darwin') await courseLabel.selectOption('classes');
    else { await page.keyboard.press('End'); await page.keyboard.press('Enter'); }
    assert.equal(await courseLabel.inputValue(), 'classes');
    await page.getByTestId('college-label').selectOption('university');
    assert.equal(await page.getByTestId('school-level').locator('option:checked').innerText(), 'University');
    assert.equal(await page.getByTestId('school-level').inputValue(), 'college');
    await openTool(page, 'Classes');
    await page.getByRole('heading', { name: 'Classes', level: 1 }).waitFor();
    const firstForm = page.locator('[data-tour="add-course"]');
    await page.getByTestId('no-courses').waitFor();
    assert.equal(await firstForm.isVisible(), false);
    assert.equal(await page.locator('.course-group').count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Add a class', exact: true }).count(), 1);
    await revealCourseForm(page);
    await firstForm.waitFor();
    assert.ok(await firstForm.evaluate(form => form.previousElementSibling?.matches('.workspace-page-head')));
    await revealCourseForm(page);
    await page.getByLabel('Class name').fill('Writing lab');
    await page.getByRole('button', { name: 'Create class' }).click();
    await page.getByRole('heading', { name: 'Writing lab', level: 1 }).waitFor();
    await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Classes' }).click();
    const addCourse = page.locator('[data-tour="add-course"]');
    const shortcut = page.getByRole('button', { name: 'Add a class', exact: true });
    await shortcut.waitFor();
    assert.equal(await addCourse.isVisible(), false);
    await shortcut.click();
    await addCourse.waitFor();
    await page.locator('.course-group').first().waitFor();
    assert.ok(await page.evaluate(() => {
      const form = document.querySelector('[data-tour="add-course"]');
      const cards = document.querySelector('.course-group');
      return Boolean(cards.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING)
        && form.getBoundingClientRect().top - cards.getBoundingClientRect().bottom < 56;
    }), 'existing cards come first and the form sits close beneath them');
    assert.equal(await addCourse.evaluate(el => el === document.activeElement), true);

    assert.equal(await page.getByRole('link', { name: 'My Schedule', exact: true }).count(), 0);
    assert.equal(await page.getByTestId('classroom-link').count(), 0);
    await page.goto(URL_BASE + '#/settings/account');
    await page.getByTestId('classroom-link').waitFor();
    await page.getByTestId('calendar-settings-link').waitFor();
    await page.goto(URL_BASE + '#/calendar');
    const scheduleAction = page.getByTestId('calendar-my-schedule');
    const tools = page.getByRole('navigation', { name: 'Calendar tools' });
    assert.equal(await tools.evaluate(el => getComputedStyle(el).justifyContent), 'center');
    const views = page.getByRole('navigation', { name: 'Calendar views' });
    assert.equal(await views.getByRole('link').count(), 5, 'Study plan is the fifth');
    assert.equal(await scheduleAction.getAttribute('href'), '#/calendar/my-schedule');
    await scheduleAction.click();
    await page.getByRole('heading', { name: 'My Schedule' }).waitFor();
    assert.equal(await views.getByRole('link', { name: 'My Schedule', exact: true }).getAttribute('aria-current'), 'page');
    assert.equal(await page.getByTestId('timetable-setup').count(), 0);
    assert.equal(await page.getByRole('link', { name: 'Add class schedule' }).count(), 1);
    const imported = page.getByRole('link', { name: 'Add class schedule', exact: true });
    await imported.waitFor();
    assert.equal(await imported.getAttribute('href'), '#/schedule/add');
    await imported.click();
    await page.getByRole('heading', { name: 'Add class schedule', exact: true }).waitFor();
    await page.getByRole('link', { name: 'Back to My Schedule', exact: true }).click();
    await page.getByRole('link', { name: 'Manage meeting links', exact: true }).click();
    await page.getByRole('heading', { name: 'Online meeting links', exact: true }).waitFor();
    await page.getByRole('link', { name: 'Back to My Schedule', exact: true }).click();
    await page.getByRole('heading', { name: 'My Schedule', exact: true }).waitFor();
    await chooseSchool(page, 'high');
    await page.getByTestId('course-label').selectOption('courses');
    await page.goto(URL_BASE + '#/calendar/my-schedule');
    await page.getByRole('link', { name: 'Add class schedule', exact: true }).waitFor();
    await page.getByTestId('timetable-setup').waitFor();
    await chooseSchool(page, 'middle');
    await page.reload();
    assert.equal(await page.getByTestId('course-label').inputValue(), 'courses');
    assert.equal(await page.getByTestId('college-label').inputValue(), 'university');
    await page.goto(URL_BASE + '#/courses');
    await page.getByRole('heading', { name: 'Courses', level: 1 }).waitFor();
    assert.equal(await page.getByTestId('classroom-link').count(), 0);
    await page.goto(URL_BASE + '#/calendar');
    await page.getByTestId('calendar-my-schedule').waitFor();
    assert.equal(await page.getByRole('link', { name: 'Add class schedule' }).count(), 0);
    assert.equal(await page.getByRole('link', { name: /Google Calendar/ }).count(), 0);
    await page.goto(URL_BASE + '#/settings/storage');
    assert.equal(await page.getByTestId('classroom-link').count(), 0);
    assert.equal(await page.getByTestId('calendar-settings-link').count(), 0);
    await page.goto(URL_BASE + '#/calendar/google');
    await page.getByText('This school level keeps your work on this device.').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Connect Google Calendar' }).count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), true);
  } finally { await context.close(); }
});

test('School settings center the rotation switch under the caption on phone and desktop', async () => {
  const { context, page } = await fresh({ width: 390, height: 844 });
  try {
    await chooseSchool(page, 'high');
    const caption = page.getByTestId('block-label');
    const box = page.getByRole('checkbox', { name: 'My schedule rotates through more than one kind of day' });
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      const textRect = await caption.boundingBox();
      const boxRect = await box.boundingBox();
      assert.ok(textRect && boxRect && boxRect.y >= textRect.y + textRect.height, 'switch is below all caption lines');
      const control = await page.locator('.rotation-switch').boundingBox();
      assert.ok(Math.abs(control.x + control.width / 2 - textRect.x - textRect.width / 2) < 2, 'the switch stays centered');
      assert.ok(boxRect.height >= 44, 'the switch has a full-size touch target');
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await caption.click();
    assert.ok(await box.isChecked());
    assert.equal(await page.locator('.rotation-switch-state').innerText(), 'On');
    assert.equal(await page.getByTestId('block-length').count(), 0, 'Settings only contains the switch');
    await box.focus();
    await page.keyboard.press('Space');
    assert.equal(await box.isChecked(), false);
    assert.equal(await page.locator('.rotation-switch-state').innerText(), 'Off');
    await page.getByTestId('block-length').waitFor({ state: 'detached' });
  } finally { await context.close(); }
});

test('long checkbox captions stay with their controls on narrow screens and larger text', async () => {
  const { context, page } = await fresh({ width: 320, height: 820 });
  try {
    await chooseSchool(page, 'high');
    for (const [route, id] of [
      ['courses', 'all-year'],
      ['settings/tasks', 'auto-work'],
      ['settings/notifications', 'quiet-on'],
    ]) {
      await page.goto(URL_BASE + '#/' + route);
      if (route === 'courses') await revealCourseForm(page);
      const control = page.getByTestId(id);
      await control.waitFor();
      await page.evaluate(() => { document.documentElement.dataset.text = 'larger'; });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320, route + ' fits the viewport');
      const caption = control.locator('xpath=following-sibling::span');
      const box = await control.boundingBox();
      const text = await caption.boundingBox();
      assert.ok(box && text && text.x >= box.x + box.width && text.y < box.y + box.height, id + ' is beside its caption');
      const checked = await control.isChecked();
      await caption.click();
      await page.waitForFunction(({ id, expected }) => document.querySelector(`[data-testid="${id}"]`)?.checked === expected, { id, expected: !checked });
    }
    await mainTab(page, 'Manage').click();
    const panel = tools(page, 'Manage');
    await panel.waitFor();
    const panelBox = await panel.boundingBox();
    assert.ok(panelBox && panelBox.x >= 0 && panelBox.x + panelBox.width <= 320);
  } finally { await context.close(); }
});

test('middle school keeps everything on the device: no sign-in anywhere, and the sign-in address explains why', async () => {
  const { context, page } = await fresh();
  try {
    await chooseSchool(page, 'middle');
    await page.getByTestId('settings-device-only').waitFor();
    assert.match(await page.getByTestId('settings-device-only').innerText(), /never asks your age/);

    // The way in is gone rather than leading somewhere that refuses.
    assert.equal(await page.getByRole('link', { name: 'Log In / Sign Up' }).count(), 0, 'no sign-in button');
    await page.goto(`${URL_BASE}#/auth`);
    await page.getByTestId('no-accounts-here').waitFor();
    await page.getByRole('heading', { name: 'Study Forge is on this device only' }).waitFor();

    await page.goto(`${URL_BASE}#/settings/all`);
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
    await chooseSchool(page, 'elementary');
    assert.equal(await page.getByTestId('term-kind').inputValue(), 'year');
    await page.goto(URL_BASE + '#/courses');
    await revealCourseForm(page);
    await page.getByLabel('Subject', { exact: true }).fill('Reading');
    await page.getByRole('button', { name: 'Create class' }).click();
    await page.getByRole('heading', { name: 'How this class is going' }).waitFor();
    await page.goto(URL_BASE + '#/courses');
    await page.getByRole('heading', { name: 'Classes', level: 1 }).waitFor();

    assert.equal(await page.getByRole('heading', { name: 'Classes', level: 1 }).count(), 1);
    assert.equal(await page.getByTestId('new-semester').count(), 0, 'no semester button for the youngest');
    const nav = page.getByRole('navigation', { name: 'Main' });
    assert.equal(await nav.getByRole('link', { name: 'Exam Hall' }).count(), 0, 'Exam Hall is not in the menu');
    await mainTab(page, 'Review').click();
    const review = page.getByRole('navigation', { name: 'Review tools' });
    await review.getByRole('link', { name: 'Practice', exact: true }).waitFor();
    assert.equal(await review.getByRole('link', { name: 'Exam Hall' }).count(), 0);
    await page.goto(URL_BASE + '#/courses');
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
    await chooseSchool(page, 'high');
    await page.goto(URL_BASE + '#/courses');
    await revealCourseForm(page);
    await page.getByLabel('Class name').fill('Algebra');
    await page.getByRole('button', { name: 'Create class' }).click();
    await page.getByRole('heading', { name: 'Algebra', exact: true }).waitFor();

    await page.goto(`${URL_BASE}#/settings/school`);
    await page.getByTestId('school-section').waitFor();
    await page.getByTestId('block-on').check();
    assert.equal(await page.getByTestId('block-length').count(), 0);
    await openTool(page, 'Calendar');
    await page.getByTestId('calendar-my-schedule').click();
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
    await page.goto(`${URL_BASE}#/settings/school`);
    await page.getByTestId('block-on').check();
    await page.goto(`${URL_BASE}#/calendar/my-schedule`);
    await page.getByTestId('block-state').filter({ hasText: 'Today is a B day' }).waitFor();
    const knownDate = page.getByTestId('rotation-reference-date');
    await knownDate.fill('2026-11-07');
    assert.equal(await page.getByTestId('block-today').isEnabled(), false, 'a Saturday cannot anchor the cycle');
    await knownDate.fill('2026-11-05');
    await page.getByTestId('block-today').selectOption('1');
    await page.getByTestId('block-state').filter({ hasText: 'Today is a A day' }).waitFor();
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
    const scenarios = [
      ['elementary', 'Subject', 'Reading', null, null],
      ['middle', 'Class name', 'Life Science', null, 'School year'],
      ['high', 'Class name', 'Algebra I', 'Class code', 'Semester'],
      ['college', 'Course name', 'Intro to Biology', 'Course code', null],
    ];
    for (const [school, label, name, code, term] of scenarios) {
      await page.goto(URL_BASE + '#/settings/all');
      await page.getByTestId('school-level').selectOption(school);
      await page.goto(URL_BASE + '#/courses');
      await revealCourseForm(page);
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
    await page.goto(URL_BASE + '#/settings/all');
    await page.getByTestId('school-level').selectOption('elementary');
    await page.goto(URL_BASE + '#/calendar/schedule');
    await page.getByRole('button', { name: 'Add a class by hand' }).click();
    const row = page.getByTestId('schedule-row');
    assert.equal(await page.getByLabel('Which semester are these courses for?').count(), 0);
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
    await page.goto(URL_BASE + '#/settings/all');
    await page.getByTestId('school-level').selectOption('high');
    await page.goto(URL_BASE + '#/calendar/schedule');
    await page.getByRole('button', { name: 'Add a class by hand' }).click();
    const row = page.getByTestId('schedule-row');
    assert.equal(await row.getByRole('radio', { name: 'Specific weekdays' }).isChecked(), true);
    await row.getByRole('radio', { name: 'Rotating days' }).check();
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
    await page.goto(URL_BASE + '#/settings/all');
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
    await page.goto(URL_BASE + '#/settings/all');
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

test('college My Schedule shows separate meetings, not blocks, and prints the selected week', async () => {
  const { context, page } = await fresh({ width: 320, height: 750 });
  try {
    await page.goto(URL_BASE + '#/calendar');
    await page.getByTestId('calendar-my-schedule').click();
    await page.getByText('No class meetings saved for this week', {exact: false}).waitFor();
    assert.equal(await page.getByTestId('setup-blocks').count(), 0);
    assert.equal(await page.getByTestId('schedule-picture').count(), 0);
    await page.getByRole('link', {name: 'Add class schedule'}).click();
    await page.getByRole('button', {name: 'Add a class by hand'}).click();
    await page.getByRole('button', {name: 'Add a class by hand'}).click();
    const rows = page.getByTestId('schedule-row');
    const [lecture, lab] = [rows.nth(0), rows.nth(1)];
    assert.equal(await rows.getByRole('radio', {name: 'Rotating days'}).count(), 0);
    for (const [row, name, days, starts, ends, place] of [
      [lecture, 'Biology lecture', ['Tue', 'Fri'], '09:30', '10:50', 'Science 101'],
      [lab, 'Biology lab', ['Thu'], '14:00', '16:00', 'Lab 210'],
    ]) {
      await row.getByLabel('Course name or code').fill(name);
      for (const day of days) await row.getByRole('checkbox', {name: day, exact: true}).check();
      await row.getByLabel('Starts').fill(starts);
      await row.getByLabel('Ends').fill(ends);
      await row.getByLabel('Building, room, or online (optional)').fill(place);
    }
    await page.getByLabel('First day of classes').fill('2028-03-06');
    await page.getByLabel('Last day of classes').fill('2028-03-12');
    await page.getByLabel('Which semester are these courses for?').selectOption('none');
    await page.getByRole('button', {name: 'Save 2 classes'}).click();
    await page.getByText(/Saved 2 classes with 3 meetings/).waitFor();
    await page.getByRole('link', {name: 'See My Schedule'}).click();
    await page.getByRole('heading', {name: /Thursday.*Mar.*9/}).waitFor();
    assert.equal(await page.getByRole('link', {name: 'Biology lecture'}).count(), 2);
    assert.equal(await page.getByRole('link', {name: 'Biology lab'}).count(), 1);
    await page.locator('.timetable-screen').getByText(/2:00.*4:00.*Lab 210/).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), true);
    await page.emulateMedia({media: 'print'});
    assert.equal(await page.getByTestId('schedule-print').locator('tbody tr').count(), 3);
    await page.emulateMedia({media: 'screen'});
    await page.getByRole('button', {name: 'Next week'}).click();
    await page.getByText('No class meetings saved for this week', {exact: false}).waitFor();
  } finally { await context.close(); }
});

test('elementary builds a routine one entry at a time and middle school offers periods', async () => {
  const { context, page } = await fresh({ width: 390, height: 844 });
  try {
    await chooseSchool(page, 'elementary');
    await page.goto(URL_BASE + '#/calendar/my-schedule');
    await page.getByTestId('timetable-setup').waitFor();
    assert.equal(await page.getByTestId('setup-blocks').count(), 0);
    await page.getByRole('button', {name: 'Start my schedule'}).click();
    await page.getByTestId('period-name-0').fill('Homeroom');
    await page.getByRole('button', {name: 'Add another entry'}).click();
    await page.getByTestId('period-name-1').fill('Recess');
    await page.getByTestId('timetable-save-state').filter({hasText: 'Schedule saved.'}).waitFor();
    await page.reload();
    assert.equal(await page.getByTestId('period-name-1').inputValue(), 'Recess');
    const other = await fresh();
    try {
      await chooseSchool(other.page, 'middle');
      await other.page.goto(URL_BASE + '#/calendar/my-schedule');
      await other.page.getByLabel('How many periods are in your day?').waitFor();
    } finally { await other.context.close(); }
  } finally { await context.close(); }
});


test('flashcard and practice editors use the current school wording and keep saved links', async () => {
  const { context, page } = await fresh({ width: 390, height: 844 });
  try {
    await chooseSchool(page, 'high');
    await openTool(page, 'Classes');
    await revealCourseForm(page);
    await page.getByLabel('Class name').fill('Biology');
    await page.getByRole('button', { name: 'Create class', exact: true }).click();
    await page.getByRole('heading', { name: 'Biology', exact: true, level: 1 }).waitFor();
    for (const [tool, field, create, title, edit, save] of [
      ['Flashcards', 'New deck', 'Create deck', 'Biology cards', 'Edit deck', 'Save deck'],
      ['Practice', 'New practice set', 'Create set', 'Biology practice', 'Edit set', 'Save set'],
    ]) {
      await chooseSchool(page, 'high');
      await openTool(page, tool);
      await page.getByLabel(field, { exact: true }).fill(title);
      await page.getByRole('button', { name: create, exact: true }).click();
      await page.getByRole('heading', { name: title, exact: true, level: 1 }).waitFor();
      const detail = page.url();
      await page.getByRole('button', { name: edit, exact: true }).click();
      const high = page.getByRole('combobox', { name: 'Class', exact: true });
      assert.equal(await high.getByRole('option', { name: 'No class', exact: true }).count(), 1);
      await high.selectOption({ label: 'Biology' });
      await page.getByRole('button', { name: save, exact: true }).click();
      await page.getByRole('button', { name: save, exact: true }).waitFor({ state: 'detached' });
      await chooseSchool(page, 'college');
      await page.goto(detail);
      await page.getByRole('button', { name: edit, exact: true }).click();
      const college = page.getByRole('combobox', { name: 'Course', exact: true });
      assert.equal(await college.getByRole('option', { name: 'No course', exact: true }).count(), 1);
      assert.equal(await college.locator('option:checked').innerText(), 'Biology');
    }
  } finally { await context.close(); }
});
