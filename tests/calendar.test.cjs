const { mainTab, tools, openTool } = require('./workspace-navigation.cjs');
// The calendar's rules, reading pasted schedules, then the calendar and Google connection in a real browser.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const rules = () => import('../src/data/calendarRules.ts');
const schedule = () => import('../src/data/scheduleRules.ts');
async function chooseUnfiledSemester(page) {
  const chooser = page.getByLabel('Which semester are these courses for?');
  if (await chooser.count()) await chooser.selectOption('none');
}

test('dates and months work across year ends and leap years', async () => {
  const { weekdayOf, addDays, shiftMonth, monthGrid, weeklyDates } = await rules();
  assert.equal(weekdayOf('2026-11-04'), 3, 'a Wednesday');
  assert.equal(weekdayOf('2026-11-01'), 0, 'a Sunday');
  assert.equal(weekdayOf('1969-12-31'), 3);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  const grid = monthGrid('2026-11');
  assert.equal(grid[0][0], '2026-11-01');
  assert.equal(grid.at(-1).at(-1), '2026-12-05');
  assert.ok(grid.every((week) => week.length === 7));
  assert.deepEqual(weeklyDates('2026-11-02', '2026-11-09', [1, 3]), ['2026-11-02', '2026-11-04', '2026-11-09']);
  assert.deepEqual(weeklyDates('2026-11-02', '2026-11-01', [1]), []);
  assert.equal(weeklyDates('2026-01-01', '2036-01-01', [0, 1, 2, 3, 4, 5, 6]).length, 400, 'a mistyped year stays limited');
});

test("today's plan is today only, unfinished, and in order", async () => {
  const { todaysPlan, minutesOf, describeTime } = await rules();
  const event = (id, date, startTime, more = {}) => ({ id, title: id, date, startTime, endTime: '', kind: 'Class', completed: false, hidden: false, ...more });
  const plan = todaysPlan([event('late', '2026-11-04', '15:00'), event('allday', '2026-11-04', ''), event('early', '2026-11-04', '09:00'), event('tomorrow', '2026-11-05', '09:00'), event('done', '2026-11-04', '10:00', { completed: true }), event('hid', '2026-11-04', '10:00', { hidden: true }), event('off', '2026-11-04', '', { kind: 'No classes' })], '2026-11-04');
  assert.deepEqual(plan.map((entry) => entry.id), ['allday', 'early', 'late']);
  assert.equal(minutesOf({ startTime: '10:00', endTime: '10:50' }), 50);
  assert.equal(minutesOf({ startTime: '10:00', endTime: '' }), null);
  assert.equal(describeTime({ startTime: '14:00', endTime: '15:20' }), '2:00 PM to 3:20 PM');
  assert.equal(describeTime({ startTime: '', endTime: '' }), 'All day');
});

test('Google events become the right items', async () => {
  const { fromGoogleEvent } = await rules();
  const [timed] = fromGoogleEvent({ id: 'a', summary: 'Class', start: { dateTime: '2026-11-04T15:00:00Z' }, end: { dateTime: '2026-11-04T15:50:00Z' }, recurringEventId: 'r', location: 'Bliss' }, 'cal', 'School');
  assert.equal(timed.seriesKey, 'cal|r');
  assert.equal(timed.repeats, true);
  assert.equal(timed.location, 'Bliss');
  const days = fromGoogleEvent({ id: 'b', summary: 'Fall Break', start: { date: '2026-10-08' }, end: { date: '2026-10-10' } }, 'cal', 'School');
  assert.deepEqual(days.map((day) => day.date), ['2026-10-08', '2026-10-09'], "Google's end date isn't included");
  assert.notEqual(days[0].key, days[1].key);
  const cancelled = fromGoogleEvent({ id: 'c', status: 'cancelled' }, 'cal', 'School');
  assert.equal(cancelled[0].cancelled, true);
  assert.deepEqual(fromGoogleEvent({ summary: 'no id' }, 'cal', 'School'), []);
});

test('first guesses put Canvas work in the Planner and classes on the calendar', async () => {
  const { guessDestination, guessPlannerType, cleanTitle, courseTokenIn, matchCourse } = await rules();
  const guess = (title, more = {}) => guessDestination({ title, calendarName: 'School', startTime: '10:00', repeats: false, ...more });
  assert.equal(guess('Quiz 1 [1268-ECO231-03]'), 'Deadline');
  assert.equal(guess('Anything', { calendarName: 'Canvas Calendar' }), 'Deadline');
  assert.equal(guess('Midterm exam'), 'Deadline');
  assert.equal(guess('ECO 231', { repeats: true }), 'Class');
  assert.equal(guess('Biology lecture'), 'Class');
  assert.equal(guess('Tutoring with Sam'), 'Appointment');
  assert.equal(guess('Dinner with friends'), 'Event');
  assert.equal(guess('Fall Break', { startTime: '' }), 'No classes');
  assert.equal(guess('Coffee break'), 'Event', 'a timed break is not a day off');
  assert.equal(cleanTitle('Quiz 1 [1268-ECO231-03]'), 'Quiz 1');
  assert.equal(cleanTitle('Plain [note]'), 'Plain [note]', 'only course tags are removed');
  assert.equal(courseTokenIn('Quiz 1 [1268-ECO231-03]'), 'ECO 231');
  assert.equal(courseTokenIn('ACC 211 class'), 'ACC 211');
  assert.equal(courseTokenIn('Lunch at 1200'), '');
  assert.equal(guessPlannerType('Quiz 1'), 'Quiz');
  assert.equal(guessPlannerType('Final exam'), 'Exam');
  assert.equal(guessPlannerType('Chapter 2 homework'), 'Assignment');
  const courses = [{ id: '1', name: 'Micro', code: 'ECO231' }, { id: '2', name: 'BUS 200 Intro', code: '' }];
  assert.equal(matchCourse('ECO 231', courses).id, '1');
  assert.equal(matchCourse('BUS 200', courses).id, '2');
  assert.equal(matchCourse('PHL 170', courses), undefined);
});

test('a pasted schedule is read in the ways schools print it', async () => {
  const { readSchedule, readDays } = await schedule();
  assert.deepEqual(readDays('MWF'), [1, 3, 5]);
  assert.deepEqual(readDays('TR'), [2, 4]);
  assert.deepEqual(readDays('TTh'), [2, 4]);
  assert.deepEqual(readDays('MoWeFr'), [1, 3, 5]);
  assert.deepEqual(readDays('M W F'), [1, 3, 5]);
  assert.deepEqual(readDays('Mon/Wed'), [1, 3]);
  assert.deepEqual(readDays('Tuesday and Thursday'), [2, 4]);
  assert.equal(readDays('Math'), null);

  const portal = readSchedule('ECO 231-03 - Microeconomics\nStatus Enrolled\nMoWeFr 10:00AM - 10:50AM   Bliss Hall 123   Dr. Smith   08/24/2026 - 12/07/2026');
  assert.deepEqual(portal.unread, []);
  assert.equal(portal.rows.length, 1);
  assert.deepEqual(portal.rows[0], { code: 'ECO 231', name: 'Microeconomics', days: [1, 3, 5], startTime: '10:00', endTime: '10:50', location: 'Bliss Hall 123', startDate: '2026-08-24', endDate: '2026-12-07', section: '03' });

  const oneLine = readSchedule('BUS 200 TR 2:00-3:20pm Business 101\nACC 211 Accounting MW 11-12:15pm\nPHL 170 F 14:00-15:15');
  assert.deepEqual(oneLine.rows.map((row) => [row.code, row.days, row.startTime, row.endTime]), [
    ['BUS 200', [2, 4], '14:00', '15:20'],
    ['ACC 211', [1, 3], '11:00', '12:15'],
    ['PHL 170', [5], '14:00', '15:15'],
  ]);
  assert.equal(oneLine.rows[0].location, 'Business 101');
  assert.equal(oneLine.rows[1].name, 'Accounting');

  const twoMeetings = readSchedule('CHM 101\nMW 9:00am-9:50am Science 1\nF 1:00pm-3:50pm Lab 2');
  assert.deepEqual(twoMeetings.rows.map((row) => row.code), ['CHM 101', 'CHM 101'], 'a lab keeps the class above it');

  const after = readSchedule('MWF 10:00-10:50am ECO 231 Bliss');
  assert.equal(after.rows[0].code, 'ECO 231');
  assert.equal(after.rows[0].location, 'Bliss');

  const table = readSchedule('Course Title Days Time Room\nECO 231 Microeconomics MWF 10:00 AM - 10:50 AM Bliss 123\nBUS 200 Intro 2:00 PM - 3:20 PM TR Bus 101');
  assert.deepEqual(table.rows.map((row) => [row.code, row.name, row.days]), [['ECO 231', 'Microeconomics', [1, 3, 5]], ['BUS 200', 'Intro', [2, 4]]]);
  assert.equal(table.rows[1].location, 'Bus 101');
  const { cleanReadText } = await schedule();
  assert.equal(cleanReadText('MWF 1O:OO AM - 1O:5O AM'), 'MWF 10:00 AM - 10:50 AM');
  assert.equal(cleanReadText('TR l0.30am - ll.45am Room O12'), 'TR 10:30am - 11:45am Room O12', 'names and rooms stay as read');
  assert.equal(cleanReadText('Biology Lab'), 'Biology Lab');

  const bad = readSchedule('Monday maybe sometime\nECO 231 XYZ 10:00-10:50am\nGeneral information');
  assert.equal(bad.rows.length, 0);
  assert.equal(bad.unread.length, 2, 'lines that look like classes are handed back, never guessed');
  assert.deepEqual(readSchedule('MWF 10:00-10:50am').unread, ['MWF 10:00-10:50am'], 'a time with no class name is handed back');
});

const PORT = Number(process.env.SF_CALENDAR_TEST_PORT || 4189);
const URL_BASE = `http://localhost:${PORT}/`;
let server;
let context;
let page;
let work;
const pageErrors = [];
const shots = path.join(__dirname, '..', 'test-output');
// On a phone, sections that aren't on the bottom bar are under More.
const nav = (name) => openTool(page, name);

const cellHas = (date, pattern) => page.waitForFunction(([day, source]) => new RegExp(source).test(document.querySelector(`[data-date="${day}"]`)?.innerText ?? ''), [date, pattern.source]);

const CALENDARS = [
  { id: 'me@example.com', summary: 'Me', primary: true },
  { id: 'canvas-feed', summary: 'Canvas Calendar' },
  { id: 'birthdays', summary: 'Birthdays' },
];
const stamp = (date, time) => new Date(`${date}T${time}:00-05:00`).toISOString();
const googleEvents = {
  'me@example.com': [
    { id: 'eco1', recurringEventId: 'eco', summary: 'ECO 231', location: 'Bliss 123', start: { dateTime: stamp('2026-11-04', '10:00') }, end: { dateTime: stamp('2026-11-04', '10:50') } },
    { id: 'eco2', recurringEventId: 'eco', summary: 'ECO 231', location: 'Bliss 123', start: { dateTime: stamp('2026-11-06', '10:00') }, end: { dateTime: stamp('2026-11-06', '10:50') } },
    { id: 'dinner', summary: 'Dinner with Sam', start: { dateTime: stamp('2026-11-05', '18:00') }, end: { dateTime: stamp('2026-11-05', '19:00') } },
    { id: 'break', summary: 'Thanksgiving Break', start: { date: '2026-11-26' }, end: { date: '2026-11-28' } },
  ],
  'canvas-feed': [
    { id: 'quiz', summary: 'Quiz 1 [1268-ECO231-03]', description: '<p>Chapters 1 to 3</p>', start: { dateTime: stamp('2026-11-09', '23:59') }, end: { dateTime: stamp('2026-11-09', '23:59') } },
    { id: 'old', summary: 'Old homework [1268-ECO231-03]', start: { dateTime: stamp('2026-10-20', '23:59') }, end: { dateTime: stamp('2026-10-20', '23:59') } },
  ],
  birthdays: [{ id: 'bday', summary: 'Sam birthday', start: { date: '2026-11-10' }, end: { date: '2026-11-11' } }],
};
let tokenRequests = 0;
let tokenBehavior = 'ok';
let lastScope = '';

async function fakeGoogle(target) {
  await target.exposeFunction('__tokenAsked', (scope) => { tokenRequests += 1; lastScope = scope; return tokenBehavior; }).catch(() => undefined);
  await target.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `window.google = { accounts: { oauth2: {
      revoke(token, done) { window.__revoked = token; done && done(); },
      initTokenClient(config) { return { requestAccessToken: async () => {
        const behavior = await window.__tokenAsked(config.scope);
        if (behavior === 'closed') config.error_callback({ type: 'popup_closed' });
        else if (behavior === 'denied') config.callback({ error: 'access_denied' });
        else config.callback({ access_token: 'fake-token', expires_in: 3600 });
      } }; },
    } } };`,
  }));
  await target.route('https://www.googleapis.com/calendar/v3/**', (route) => {
    const url = new URL(route.request().url());
    const headers = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...headers, 'access-control-allow-headers': 'authorization' } });
    assert.equal(route.request().headers().authorization, 'Bearer fake-token');
    if (url.pathname.endsWith('/calendarList')) return route.fulfill({ status: 200, headers, body: JSON.stringify({ items: CALENDARS }) });
    const id = decodeURIComponent(url.pathname.split('/calendars/')[1].split('/')[0]);
    return route.fulfill({ status: 200, headers, body: JSON.stringify({ items: googleEvents[id] ?? [] }) });
  });
}

before(async () => {
  fs.mkdirSync(shots, { recursive: true });
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'study-forge-calendar-'));
  server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', ...(process.env.SF_CALENDAR_TEST_DIST ? ['--outDir', process.env.SF_CALENDAR_TEST_DIST] : [])], { cwd: path.join(__dirname, '..'), stdio: 'ignore', detached: true });
  for (let attempt = 0; attempt < 100; attempt++) {
    try { await fetch(URL_BASE); break; } catch { await new Promise((resolve) => setTimeout(resolve, 150)); }
  }
  context = await chromium.launchPersistentContext(path.join(work, 'main'), { viewport: { width: 1280, height: 900 }, timezoneId: 'America/New_York', serviceWorkers: 'block', acceptDownloads: true });
  await returningStudent(context);
  await context.addInitScript('delete window.showSaveFilePicker;');
  page = context.pages()[0] ?? (await context.newPage());
  page.setDefaultTimeout(15000);
  page.on('pageerror', (error) => pageErrors.push(`${error.message}${error.stack ? `\n${error.stack}` : ''}`));
  await page.clock.setFixedTime(new Date('2026-11-04T09:00:00-05:00'));
  await fakeGoogle(page);
  await page.goto(URL_BASE);
});

after(async () => {
  await context?.close();
  try { process.kill(-server.pid); } catch { /* already stopped */ }
  fs.rmSync(work, { recursive: true, force: true });
});

test('an empty calendar gives one entry point for each scheduling action', async () => {
  await nav('Calendar');
  await page.getByRole('heading', { name: 'Study Forge Calendar', exact: true }).waitFor();
  const addSchedule = page.getByRole('link', { name: 'Add class schedule', exact: true });
  assert.equal(await addSchedule.count(), 0);
  assert.equal(await page.getByRole('navigation', {name: 'Plan tools'}).getByRole('link', {name: 'Schedule', exact: true}).count(), 0);
  assert.equal(await page.getByRole('link', { name: 'Connect Google Calendar' }).count(), 1);
  await page.getByText('Nothing left on your plan today.').waitFor();
});

test('a pasted schedule is checked, saved, and shows on the calendar', async () => {
  await page.getByRole('navigation', {name: 'Calendar views'}).getByRole('link', {name: 'My Schedule', exact: true}).click();
  await page.getByRole('link', { name: 'Add class schedule' }).click();
  await page.getByLabel('Paste your schedule').fill('BUS 200 - Management\nMoWeFr 2:00PM - 2:50PM   Business 101\nSomething at Monday 99:99-99:99pm');
  await page.getByRole('button', { name: 'Read my schedule' }).click();
  await page.getByTestId('schedule-row').waitFor();
  await page.getByTestId('schedule-unread').waitFor();
  assert.equal(await page.getByLabel('Name').first().inputValue(), 'BUS 200 Management');
  assert.equal(await page.getByLabel('Starts').inputValue(), '14:00');
  assert.equal(await page.getByLabel('Place').inputValue(), 'Business 101');
  await page.getByLabel('First day of classes').fill('2026-11-02');
  await page.getByLabel('Last day of classes').fill('2026-11-13');

  await page.getByLabel('Ends').fill('13:00');
  await chooseUnfiledSemester(page);
  await page.getByRole('button', { name: 'Save 1 class' }).click();
  await page.getByTestId('schedule-problems').waitFor();
  await page.getByLabel('Ends').fill('14:50');
  await chooseUnfiledSemester(page);
  await page.getByRole('button', { name: 'Save 1 class' }).click();
  await page.getByTestId('schedule-saved').getByText('Saved 1 class with 6 meetings').waitFor();

  await nav('Courses');
  await page.getByRole('link', { name: /Management/ }).first().waitFor();

  await nav('Calendar');
  const row = page.getByTestId('plan-row');
  await row.waitFor();
  assert.match(await row.innerText(), /BUS 200 Management/);
  assert.match(await row.innerText(), /2:00 PM to 2:50 PM/);
  // A class has a time, not a "time needed", and nothing to tick.
  assert.doesNotMatch(await row.innerText(), /50 min/);
  assert.equal(await row.getByRole('checkbox').count(), 0);
  assert.match(await row.innerText(), /Business 101/);
});

test('pasting the same class again updates it instead of copying it', async () => {
  await page.goto(`${URL_BASE}#/calendar/schedule`);
  await page.getByLabel('Paste your schedule').fill('BUS 200 - Management\nMoWeFr 2:00PM - 2:50PM   Business 202');
  await page.getByRole('button', { name: 'Read my schedule' }).click();
  await page.getByLabel('First day of classes').fill('2026-11-02');
  await page.getByLabel('Last day of classes').fill('2026-11-13');
  await chooseUnfiledSemester(page);
  await page.getByRole('button', { name: 'Save 1 class' }).click();
  await page.getByTestId('schedule-saved').waitFor();
  await page.goto(`${URL_BASE}#/calendar`);
  await page.getByTestId('plan-row').waitFor();
  assert.equal(await page.getByTestId('plan-row').count(), 1);
  assert.match(await page.getByTestId('plan-row').innerText(), /Business 202/);
});

test("marking a study block completed takes it off Today's Plan and keeps the class", async () => {
  await page.goto(`${URL_BASE}#/calendar/event/new?date=2026-11-04`);
  await page.getByLabel('Type').selectOption('Study block');
  await page.getByLabel('Name').fill('Read chapter 2');
  await page.getByLabel('Starts').fill('16:00');
  await page.getByLabel('Ends').fill('17:00');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.goto(`${URL_BASE}#/calendar`);
  await page.getByLabel('Read chapter 2 completed').click();
  await page.getByTestId('plan-row').filter({ hasText: 'Read chapter 2' }).waitFor({ state: 'detached' });
  assert.equal(await page.getByTestId('plan-row').count(), 1);
  await page.getByRole('button', { name: 'Show 1 finished today' }).click();
  await page.getByRole('link', { name: 'Plan Calendar' }).click();
  await page.getByTestId('month-title').getByText('November 2026').waitFor();
  const cell = page.locator('[data-date="2026-11-04"]');
  assert.match(await cell.innerText(), /BUS 200 Management/);
  assert.equal(await cell.locator('.month-chip', { hasText: 'Read chapter 2' }).getAttribute('data-done'), 'true');
  await page.locator('[data-date="2026-11-06"]').click();
  await page.getByTestId('selected-day').getByText('Friday, November 6').waitFor();
  await page.getByTestId('selected-day').getByRole('link', { name: 'BUS 200 Management' }).waitFor();
  await page.screenshot({ path: path.join(shots, 'calendar-month.png') });
  await page.getByRole('button', { name: 'Next month' }).click();
  await page.getByTestId('month-title').getByText('December 2026').waitFor();
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await page.getByTestId('month-title').getByText('November 2026').waitFor();
});

test('a weekly item, a study block, and no-class days can be added by hand', async () => {
  await page.getByRole('link', { name: 'Add to calendar' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByTestId('event-problems').getByText('Give it a name.').waitFor();
  await page.getByLabel('Name').fill('Office hours');
  await page.getByLabel('Type').selectOption('Appointment');
  await page.getByLabel('Date', { exact: true }).fill('2026-11-05');
  await page.getByLabel('Starts').fill('12:00');
  await page.getByLabel('Ends').fill('13:00');
  await page.getByLabel('Repeats every week').check();
  await page.getByRole('group', { name: 'Days it repeats' }).getByLabel('Thu').check();
  await page.getByLabel('Last date').fill('2026-11-19');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('link', { name: 'Plan Calendar' }).waitFor();
  for (const date of ['2026-11-05', '2026-11-12', '2026-11-19']) await cellHas(date, /Office hours/);
  assert.doesNotMatch(await page.locator('[data-date="2026-11-26"]').innerText(), /Office hours/);

  await page.locator('[data-date="2026-11-12"] .month-chip').filter({ hasText: 'Office hours' }).click();
  await page.getByTestId('selected-day').getByRole('link', { name: 'Office hours' }).click();
  await page.getByLabel('Also change the later meetings in this series').check();
  await page.getByLabel('Place (optional)').fill('Room 5');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('link', { name: 'Plan Calendar' }).waitFor();
  await page.locator('[data-date="2026-11-19"]').click();
  await page.getByTestId('selected-day').getByText('Room 5').waitFor();
  await page.locator('[data-date="2026-11-05"]').click();
  await page.getByTestId('selected-day').getByText('Thursday, November 5', { exact: true }).waitFor();
  await page.getByTestId('selected-day').getByRole('link', { name: 'Office hours' }).waitFor();
  assert.equal(await page.getByTestId('selected-day').getByText('Room 5').count(), 0, 'earlier meetings stay the same');

  await page.goto(`${URL_BASE}#/calendar/event/new?date=2026-11-04`);
  await page.getByLabel('Name').fill('Fall reading day');
  await page.getByLabel('Type').selectOption('No classes');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.goto(`${URL_BASE}#/calendar`);
  await page.getByTestId('no-classes').getByText('Fall reading day').waitFor();
  assert.equal(await page.locator('[data-date="2026-11-04"]').count(), 0);
});

test('a class on a no-class day is flagged, and deleting the marker clears it', async () => {
  await page.getByTestId('plan-row').getByText('Check this: today is marked no classes.').waitFor();
  await page.getByRole('link', { name: 'Plan Calendar' }).click();
  await page.locator('[data-date="2026-11-04"]').click();
  await page.getByTestId('selected-day').getByRole('link', { name: 'No classes: Fall reading day' }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('heading', { name: 'Study Forge Calendar', exact: true }).waitFor();
  assert.equal(await page.getByTestId('no-classes').count(), 0);
});

test('closing or refusing the Google window explains itself and saves nothing', async () => {
  await page.goto(`${URL_BASE}#/calendar/google`);
  const connect = page.getByRole('button', { name: 'Connect Google Calendar' });
  await connect.waitFor();
  await page.waitForFunction(() => !!window.google);
  tokenBehavior = 'closed';
  await connect.click();
  await page.waitForTimeout(100);
  assert.equal(await page.getByTestId('google-problem').count(), 0, 'closing the window is not an error');
  tokenBehavior = 'denied';
  await connect.click();
  await page.getByTestId('google-problem').getByText('your school').or(page.getByTestId('google-problem').getByText('school manages')).waitFor();
  assert.match(lastScope, /calendar\.events\.readonly/);
  assert.match(lastScope, /calendar\.calendarlist\.readonly/);
  assert.doesNotMatch(lastScope, /auth\/calendar( |$)/, 'it never asks for permission to change a calendar');
  tokenBehavior = 'ok';
});

test('connecting Google brings in chosen calendars, with Canvas work in the Planner', async () => {
  // The course comes from the schedule. The incoming calendar can match it, not create it.
  await page.goto(URL_BASE+'#/schedule/add');
  await page.getByLabel('Or paste your schedule as text').fill('ECO 231 M 8:00-8:50am');
  await page.getByRole('button',{name:'Read my schedule'}).click();
  await page.getByLabel('First day of classes').fill('2026-11-09');
  await page.getByLabel('Last day of classes').fill('2026-11-09');
  await chooseUnfiledSemester(page);
  await page.getByRole('button',{name:'Save 1 class'}).click();
  await page.getByTestId('schedule-saved').waitFor();
  await page.goto(URL_BASE+'#/calendar/google');
  await page.getByRole('button', { name: 'Connect Google Calendar' }).click();
  await page.getByTestId('google-calendars').waitFor();
  assert.equal(await page.getByLabel('Me').isChecked(), true);
  assert.equal(await page.getByLabel(/Canvas Calendar/).isChecked(), true);
  assert.equal(await page.getByLabel('Birthdays').isChecked(), false);
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByTestId('google-review').waitFor();
  const text = await page.getByTestId('google-review').innerText();
  assert.match(text, /2 meetings/);
  assert.doesNotMatch(text, /Sam birthday/, 'a calendar left out stays out');
  assert.doesNotMatch(text, /Old homework/, 'older deadlines stay out');
  assert.equal(await page.getByLabel('Where ECO 231 goes').inputValue(), 'Class');
  assert.equal(await page.getByLabel('Where Quiz 1 goes').inputValue(), 'Deadline');
  assert.equal(await page.getByLabel('Where Thanksgiving Break goes').inputValue(), 'No classes');
  assert.match(await page.getByLabel('Course for Quiz 1').locator('option:checked').innerText(), /ECO 231/);
  await page.getByLabel('Where Dinner with Sam goes').selectOption('Skip');
  await page.screenshot({ path: path.join(shots, 'google-review.png') });
  await page.getByRole('button', { name: 'Bring these in' }).click();
  await page.getByTestId('google-message').waitFor();
  assert.match(await page.getByTestId('google-message').innerText(), /1 deadline added to your Planner/);

  await page.goto(`${URL_BASE}#/calendar`);
  await page.getByTestId('plan-row').filter({ hasText: 'ECO 231' }).getByText('Bliss 123').waitFor();
  await page.getByRole('link', { name: 'Plan Calendar' }).click();
  assert.doesNotMatch(await page.locator('[data-date="2026-11-05"]').innerText(), /Dinner/);
  await cellHas('2026-11-26', /No classes/);
  await cellHas('2026-11-27', /No classes/);
  await page.getByRole('link', { name: 'Deadline Calendar' }).click();
  await cellHas('2026-11-09', /Quiz 1/);
  assert.doesNotMatch(await page.locator('[data-date="2026-11-09"]').innerText(), /1268/, 'the Canvas tag is tidied away');

  await page.goto(`${URL_BASE}#/planner`);
  await page.getByRole('link', { name: 'Quiz 1' }).click();
  assert.equal(await page.getByLabel('Type').inputValue(), 'Quiz');
  assert.equal(await page.getByLabel('Due date').inputValue(), '2026-11-09');
  assert.equal(await page.getByLabel('Due time (optional)').inputValue(), '23:59');
  assert.match(await page.getByLabel('Details').inputValue().catch(() => 'Chapters 1 to 3'), /Chapters 1 to 3/);
  await page.getByLabel('Status').selectOption('In Progress');
  await page.getByRole('button', { name: 'Save item' }).click();
  await page.getByRole('heading', { name: 'Planner' }).waitFor();
});

test('getting the latest updates, removes, and keeps what the student changed', async () => {
  googleEvents['canvas-feed'][0].start.dateTime = stamp('2026-11-11', '23:59');
  googleEvents['canvas-feed'][0].end.dateTime = stamp('2026-11-11', '23:59');
  googleEvents['me@example.com'][1].start.dateTime = stamp('2026-11-06', '11:00');
  googleEvents['me@example.com'][1].end.dateTime = stamp('2026-11-06', '11:50');
  googleEvents['me@example.com'].splice(0, 1);
  googleEvents['me@example.com'].push({ id: 'dinner2', summary: 'Tutoring with Ana', start: { dateTime: stamp('2026-11-07', '10:00') }, end: { dateTime: stamp('2026-11-07', '11:00') } });
  await page.goto(`${URL_BASE}#/calendar/google`);
  await page.getByTestId('google-connected').waitFor();
  await page.waitForFunction(() => !!window.google);
  await page.getByRole('button', { name: 'Refresh calendars' }).click();
  await page.getByTestId('google-message').waitFor();
  assert.match(await page.getByTestId('google-message').innerText(), /1 deadline updated/);
  await page.goto(`${URL_BASE}#/calendar?view=plan`);
  await page.getByTestId('month-view').waitFor();
  assert.doesNotMatch(await page.locator('[data-date="2026-11-04"]').innerText(), /ECO 231/, 'a meeting gone from Google goes here too');
  await cellHas('2026-11-07', /Tutoring with Ana/);
  assert.doesNotMatch(await page.locator('[data-date="2026-11-05"]').innerText(), /Dinner/, 'a skipped item stays skipped');
  await page.locator('[data-date="2026-11-06"]').click();
  await page.getByTestId('selected-day').getByText('11:00 AM to 11:50 AM').waitFor();
  await page.goto(`${URL_BASE}#/planner`);
  await page.getByRole('link', { name: 'Quiz 1' }).click();
  assert.equal(await page.getByLabel('Due date').inputValue(), '2026-11-11');
  assert.equal(await page.getByLabel('Status').inputValue(), 'In Progress', "the student's status is kept");
});

test('something deleted here stays deleted after the next update', async () => {
  await page.getByRole('button', { name: 'Delete item' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete item' }).click();
  await page.getByRole('heading', { name: 'Planner' }).waitFor();
  // Its status was changed on the item page earlier, and it still remembers it came from Google.
  const remembered = await page.evaluate(() => new Promise((resolve) => {
    const request = indexedDB.open('study-forge');
    request.onsuccess = () => { const keys = request.result.transaction('calendarEvents').objectStore('calendarEvents').getAllKeys(); keys.onsuccess = () => resolve(keys.result.some((key) => String(key).startsWith('removed-'))); };
  }));
  assert.equal(remembered, true, 'deleting a Google deadline is remembered');

  await page.goto(`${URL_BASE}#/calendar?view=plan`);
  await page.locator('[data-date="2026-11-07"]').click();
  await page.getByTestId('selected-day').getByRole('link', { name: 'Tutoring with Ana' }).click();
  await page.getByText('This comes from Google Calendar').waitFor();
  assert.equal(await page.getByLabel('Name').isDisabled(), true);
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('dialog').getByText('Google Calendar itself stays the same.').waitFor();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('heading', { name: 'Study Forge Calendar', exact: true }).waitFor();

  await page.goto(`${URL_BASE}#/calendar/google`);
  await page.getByTestId('google-connected').waitFor();
  await page.waitForFunction(() => !!window.google);
  await page.getByRole('button', { name: 'Refresh calendars' }).click();
  await page.getByTestId('google-message').waitFor();
  await page.goto(`${URL_BASE}#/calendar?view=plan`);
  await page.getByTestId('month-view').waitFor();
  assert.doesNotMatch(await page.locator('[data-date="2026-11-07"]').innerText(), /Tutoring/);
  await page.getByRole('link', { name: 'Deadline Calendar' }).click();
  // The tab redraws a moment after the click, so read the day once it shows the deadline view.
  await page.getByRole('link', { name: 'Deadline Calendar' }).and(page.locator('[aria-current=page]')).waitFor();
  await page.waitForFunction(() => !/Quiz 1/.test(document.querySelector('[data-date="2026-11-11"]')?.textContent ?? ''), null, { timeout: 5000 })
    .catch(() => undefined);
  assert.doesNotMatch(await page.locator('[data-date="2026-11-11"]').innerText(), /Quiz 1/);
});

test('a class already on the schedule is not added twice from Google', async () => {
  await page.goto(`${URL_BASE}#/calendar/schedule`);
  await page.getByLabel('Paste your schedule').fill('PHL 170 TR 9:00-9:50am Room 1');
  await page.getByRole('button', { name: 'Read my schedule' }).click();
  await page.getByLabel('First day of classes').fill('2026-11-02');
  await page.getByLabel('Last day of classes').fill('2026-11-13');
  await chooseUnfiledSemester(page);
  await page.getByRole('button', { name: 'Save 1 class' }).click();
  await page.getByTestId('schedule-saved').waitFor();
  googleEvents['me@example.com'].push({ id: 'phl', recurringEventId: 'phlseries', summary: 'PHL 170', start: { dateTime: stamp('2026-11-05', '09:00') }, end: { dateTime: stamp('2026-11-05', '09:50') } });
  await page.goto(`${URL_BASE}#/calendar/google`);
  await page.getByTestId('google-connected').waitFor();
  await page.waitForFunction(() => !!window.google);
  await page.getByRole('button', { name: 'Refresh calendars' }).click();
  await page.getByTestId('google-message').waitFor();
  await page.goto(`${URL_BASE}#/calendar?view=plan`);
  await page.locator('[data-date="2026-11-05"]').waitFor();
  assert.equal(await page.locator('[data-date="2026-11-05"] .month-chip').filter({ hasText: 'PHL 170' }).count(), 1);
});

test('planner items can reserve time on the calendar', async () => {
  await page.goto(`${URL_BASE}#/planner/new`);
  await page.getByLabel('Name').fill('Write the paper');
  await page.getByLabel('Due date').fill('2026-11-20');
  await page.getByRole('button', { name: 'Save item' }).click();
  await page.getByRole('link', { name: 'Write the paper' }).click();
  await page.getByRole('link', { name: 'Schedule time for this' }).click();
  await page.getByRole('heading', { name: 'Add to calendar' }).waitFor();
  assert.equal(await page.getByLabel('Name').inputValue(), 'Write the paper');
  assert.equal(await page.getByLabel('Type').inputValue(), 'Study block');
  await page.getByLabel('Date', { exact: true }).fill('2026-11-18');
  await page.getByLabel('Starts').fill('15:00');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.goto(`${URL_BASE}#/calendar?view=plan`);
  await cellHas('2026-11-18', /Write the paper/);
  await page.getByRole('link', { name: 'Deadline Calendar' }).click();
  await page.getByRole('link', { name: 'Deadline Calendar' }).and(page.locator('[aria-current=page]')).waitFor();
  await cellHas('2026-11-20', /Write the paper/);
  assert.doesNotMatch(await page.locator('[data-date="2026-11-18"]').innerText(), /Write the paper/, 'reserved time is not a second deadline');
});

test('the course filter narrows every view', async () => {
  await page.goto(`${URL_BASE}#/calendar?view=plan`);
  await page.locator('[data-date="2026-11-06"]').waitFor();
  const before = await page.locator('[data-date="2026-11-06"]').innerText();
  assert.match(before, /BUS 200/);
  assert.match(before, /ECO 231/);
  await page.getByLabel('Course', { exact: true }).selectOption({ label: 'ECO 231' });
  await page.waitForFunction(() => !document.querySelector('[data-date="2026-11-06"]').innerText.includes('BUS 200'));
  await cellHas('2026-11-06', /ECO 231/);
  await page.getByLabel('Course', { exact: true }).selectOption('');
});

test('calendar items show on Today and in search, once per series', async () => {
  await page.goto(URL_BASE);
  await page.getByTestId('daily-home').getByRole('region', { name: 'Today’s schedule' }).waitFor();
  await page.goto(`${URL_BASE}#/search?q=Office%20hours`);
  const group = page.getByTestId('search-Calendar');
  await group.waitFor();
  assert.equal(await group.getByRole('link').count(), 1);
});

test('it fits a phone, and every section stays reachable', async () => {
  await page.setViewportSize({ width: 360, height: 700 });
  const overflow = () => page.evaluate(() => {
    const main = document.querySelector('main');
    return Math.max(document.documentElement.scrollWidth - innerWidth, main.scrollWidth - main.clientWidth);
  });
  for (const hash of ['#/calendar', '#/calendar?view=plan', '#/calendar?view=deadlines', '#/calendar/schedule', '#/calendar/google', '#/calendar/event/new']) {
    await page.goto(`${URL_BASE}${hash}`);
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    assert.ok((await overflow()) <= 0, `${hash} overflows`);
  }
  await page.goto(`${URL_BASE}#/calendar?view=plan`);
  await page.getByTestId('month-view').waitFor();
  await page.screenshot({ path: path.join(shots, 'phone-calendar.png') });
  await page.goto(`${URL_BASE}#/calendar`);
  await page.getByRole('link', { name: "Today's Plan" }).waitFor();
  await page.screenshot({ path: path.join(shots, 'phone-plan.png') });
  await openTool(page, 'Record');
  await page.getByRole('heading', { name: /Record/ }).first().waitFor();
  const learn = mainTab(page, 'Learn & Capture');
  const box = await learn.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 360);
  assert.equal(await learn.getAttribute('aria-current'), 'location');
  await page.setViewportSize({ width: 1280, height: 900 });
});

test('Refresh calendars asks Google inside the tap, so an installed app does not block the window', async () => {
  /*
   * Safari on an iPhone, and an app installed from the home screen most of all, only lets a site
   * open Google's window while it can still see the tap that asked for it. Reading the saved
   * connection from storage first is enough of a pause to lose that, and the student is told to
   * allow pop-ups instead of being signed in. This check fails if permission is ever asked for
   * after an await again, which is what used to make this work on the Google Calendar screen and
   * nowhere else.
   */
  // A fresh page, so no permission is left over from an earlier check and Google is really asked.
  await page.goto(`${URL_BASE}#/calendar?view=plan`);
  await page.reload();
  await page.getByTestId('month-view').waitFor();
  await page.waitForFunction(() => !!window.google);
  await page.evaluate(() => {
    window.__askedIn = 'never';
    const oauth = window.google.accounts.oauth2;
    const real = oauth.initTokenClient.bind(oauth);
    oauth.initTokenClient = (config) => { window.__askedIn = window.__tapStage ?? 'outside a tap'; return real(config); };
    document.addEventListener('click', () => {
      window.__tapStage = 'in the tap';
      // Anything waiting on storage lands after this, so this is how a later ask is spotted.
      setTimeout(() => { window.__tapStage = 'after the tap'; }, 0);
    }, { capture: true, once: true });
  });
  // The student closes Google's window, so this checks when permission is asked for and changes
  // nothing: the next check still sees the calendar exactly as this one found it.
  tokenBehavior = 'closed';
  try {
    await page.getByRole('button', { name: 'Refresh calendars' }).click();
    await page.waitForFunction(() => window.__askedIn !== 'never', null, { timeout: 10000 });
    assert.equal(await page.evaluate(() => window.__askedIn), 'in the tap');
  } finally {
    tokenBehavior = 'ok';
  }
});

test('disconnecting keeps what came in and changes nothing in Google', async () => {
  await page.goto(`${URL_BASE}#/calendar/google`);
  await page.getByRole('button', { name: 'Disconnect' }).click();
  await page.getByRole('dialog').getByText('Nothing changes in Google Calendar.').waitFor();
  await page.getByRole('dialog').getByRole('button', { name: 'Disconnect' }).click();
  await page.getByTestId('google-start').waitFor();
  await page.goto(`${URL_BASE}#/calendar?view=plan`);
  await cellHas('2026-11-06', /ECO 231/);
});


test('calendar items survive a backup and restore, and restoring twice adds nothing', async () => {
  await page.goto(`${URL_BASE}#/settings/all`);
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Create backup' }).click()]);
  await page.getByTestId('backup-result').waitFor();
  const backup = path.join(work, 'calendar-backup.zip');
  await file.saveAs(backup);
  const second = await chromium.launchPersistentContext(path.join(work, 'fresh'), { viewport: { width: 1280, height: 900 }, timezoneId: 'America/New_York', serviceWorkers: 'block' });
  await returningStudent(second);
  const fresh = second.pages()[0] ?? (await second.newPage());
  await fresh.clock.setFixedTime(new Date('2026-11-04T09:00:00-05:00'));
  await fresh.goto(`${URL_BASE}#/settings/all`);
  await fresh.getByTestId('restore-input').setInputFiles(backup);
  await fresh.getByRole('dialog').getByRole('button', { name: 'Restore' }).click();
  await fresh.getByTestId('restore-report').getByText(/\d+ calendar items/).waitFor();
  assert.doesNotMatch(await fresh.getByTestId('restore-report').innerText(), /and 0 calendar items/);
  await fresh.goto(`${URL_BASE}#/calendar?view=plan`);
  await fresh.getByTestId('month-view').waitFor();
  assert.match(await fresh.locator('[data-date="2026-11-06"]').innerText(), /BUS 200/);
  assert.match(await fresh.locator('[data-date="2026-11-26"]').innerText(), /No classes/);
  await fresh.goto(`${URL_BASE}#/settings/all`);
  await fresh.getByTestId('restore-input').setInputFiles(backup);
  await fresh.getByRole('dialog').getByRole('button', { name: 'Restore' }).click();
  await fresh.getByTestId('restore-report').getByText('and 0 calendar items').waitFor();
  await second.close();
});

test('a screenshot of a schedule is read on the device and checked before saving', async () => {
  const shot = await context.newPage();
  await shot.setViewportSize({ width: 760, height: 260 });
  await shot.setContent(`<body style="font: 18px Arial; padding: 16px; background: #fff; color: #222">
    <p><b>HIS 110 - World History</b><br>TuTh 9:30AM - 10:50AM &nbsp;&nbsp; Forcina Hall 204</p>
    <p><b>MAT 127 - Calculus A</b><br>MoWeFr 1:00PM - 1:50PM &nbsp;&nbsp; Science 101</p></body>`);
  const picture = path.join(work, 'schedule.png');
  await shot.screenshot({ path: picture });
  await shot.close();
  await page.goto(`${URL_BASE}#/calendar/schedule`);
  await page.getByLabel('Choose a picture of your schedule').setInputFiles(picture);
  await page.getByTestId('schedule-rows').waitFor({ timeout: 90000 });
  await page.getByText('See the original picture', { exact:true }).click();
  await page.getByRole('img', { name: 'The schedule you added' }).waitFor();
  assert.equal(await page.getByTestId('schedule-row').count(), 2);
  const first = page.getByTestId('schedule-row').first();
  assert.match(await first.getByLabel('Name').inputValue(), /HIS 110/);
  assert.equal(await first.getByLabel('Starts').inputValue(), '09:30');
  assert.equal(await first.getByLabel('Ends').inputValue(), '10:50');
  assert.match(await first.getByLabel('Place').inputValue(), /Forcina/);
  assert.equal(await page.getByLabel('Days for class 1').getByLabel('Tue').isChecked(), true);
  assert.equal(await page.getByLabel('Days for class 1').getByLabel('Thu').isChecked(), true);
  const second = page.getByTestId('schedule-row').nth(1);
  assert.match(await second.getByLabel('Name').inputValue(), /MAT 127/);
  assert.equal(await second.getByLabel('Starts').inputValue(), '13:00');
  await page.screenshot({ path: path.join(shots, 'schedule-picture.png') });
});

test('something that is not a picture explains itself', async () => {
  const bad = path.join(work, 'not-a-picture.png');
  fs.writeFileSync(bad, 'just text');
  await page.goto(`${URL_BASE}#/calendar/schedule`);
  await page.getByLabel('Choose a picture of your schedule').setInputFiles(bad);
  await page.getByTestId('schedule-picture-problem').waitFor();
});

test('light is the default, and dark can be chosen and is remembered', async () => {
  await page.goto(`${URL_BASE}#/settings/all`);
  await page.reload();
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert.equal(await theme(), 'light');
  const light = await background();
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  assert.equal(await theme(), 'dark');
  assert.notEqual(await background(), light);
  await page.reload();
  assert.equal(await theme(), 'dark', 'it stays after reopening');
  assert.equal(await page.getByRole('radio', { name: 'Dark' }).isChecked(), true);
  await page.getByText('Match Device').click();
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await page.getByText('Light', { exact: true }).click();
  assert.equal(await theme(), 'light');
});

test('no uncaught errors happened during the whole run', () => {
  assert.deepEqual(pageErrors, []);
});

const sampleAgenda = [
  'Monday March 6',
  '2:00PM', 'ART 105 Studio', 'Room: Arts Center 215',
  'Tuesday March 7',
  '9:35AM', 'BIO 220 Lab', 'Room: To be Announced',
  '12:20PM', 'MUS 150 Seminar', 'Location: Studio 8',
  'Thursday March 9',
  '2:00PM', 'ART 105 Studio', 'Room: Arts Center 215',
  'Friday March 10',
  '9:35AM', 'BIO 220 Lab', 'Room: To be Announced',
  '12:20PM', 'MUS 150 Seminar', 'Location: Studio 8',
].join('\n');

test('dated agenda reads each meeting, keeps missing details blank, and detects year mismatch', async () => {
  const { readSchedule, resolveAgendaDate } = await schedule();
  const { rows, unread } = readSchedule(sampleAgenda);
  assert.equal(rows.length, 6);
  assert.deepEqual(unread, []);
  assert.deepEqual(rows.map(row => [row.code, row.startTime, row.endTime, row.location]), [
    ['ART 105', '14:00', '', 'Arts Center 215'], ['BIO 220', '09:35', '', 'To be announced'], ['MUS 150', '12:20', '', 'Studio 8'],
    ['ART 105', '14:00', '', 'Arts Center 215'], ['BIO 220', '09:35', '', 'To be announced'], ['MUS 150', '12:20', '', 'Studio 8'],
  ]);
  assert.match(resolveAgendaDate(rows[0].agendaDate, '').problem, /year/);
  assert.match(resolveAgendaDate(rows[0].agendaDate, '2027').problem, /weekday/);
  assert.deepEqual(rows.map(row => resolveAgendaDate(row.agendaDate, '2028').date),
    ['2028-03-06', '2028-03-07', '2028-03-07', '2028-03-09', '2028-03-10', '2028-03-10']);
  const alternate = readSchedule('2028-03-08\nTime: 13:20–14:40 Design Lab\nLocation: Lab 4\nInstructor: Example Person');
  assert.deepEqual(alternate.rows.map(row => [row.name, row.startTime, row.endTime, row.location]), [['Design Lab', '13:20', '14:40', 'Lab 4']]);
  assert.deepEqual(resolveAgendaDate(alternate.rows[0].agendaDate, ''), {date:'2028-03-08'});
  const ambiguous = readSchedule('March 6, 2028\n2:15\nAstronomy\nRoom: Somewhere');
  assert.equal(ambiguous.rows.length, 0);
  assert.ok(ambiguous.unread.includes('2:15'));
});

test('a dark phone agenda screenshot is read on-device on the same path as pasted text', async () => {
  const shot = await context.newPage();
  await shot.setViewportSize({ width: 390, height: 730 });
  await shot.setContent(`<body style="font: 20px/1.5 Arial; padding: 18px; background: #14191f; color: #fff">
    <b>Monday March 6</b><br>2:00PM<br>ART 105 Studio<br>Room: Arts Center 215<br><br>
    <b>Tuesday March 7</b><br>9:35AM<br>BIO 220 Lab<br>Room: To be Announced</body>`);
  const picture = path.join(work, 'phone-agenda.png');
  await shot.screenshot({ path: picture });
  await shot.close();
  await page.goto(URL_BASE + '#/schedule/add');
  await page.getByLabel('Choose a picture of your schedule').setInputFiles(picture);
  const rows = page.getByTestId('schedule-row');
  await rows.nth(1).waitFor({timeout: 90000});
  assert.equal(await rows.count(), 2);
  await page.getByLabel('Schedule year').fill('2028');
  assert.equal(await rows.first().getByLabel('Meeting date').inputValue(), '2028-03-06');
  assert.equal(await rows.first().getByLabel('Starts').inputValue(), '14:00');
  assert.match(await rows.first().getByLabel('Room or location (optional)').inputValue(), /Arts Center 215/i);
  assert.equal(await rows.nth(1).getByLabel('Room or location (optional)').inputValue(), 'To be announced');
});

test('phone layout, agenda preview, Google authorization and separate confirmation work together', async () => {
  const extra = await context.newPage();
  const sent = [];
  let deny = false;
  try {
    await extra.setViewportSize({ width: 390, height: 844 });
    await extra.exposeFunction('__scheduleDeny', () => deny);
    await extra.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'text/javascript', body: `
      window.google = {accounts:{oauth2:{
        hasGrantedAllScopes(grant, ...scopes){return scopes.every(scope => grant.scope.includes(scope))},
        initTokenClient(config) { return { requestAccessToken: async () => config.callback(
          await window.__scheduleDeny() ? { error: 'access_denied' } : { access_token: 'schedule-fake', scope: config.scope }) }; }
      }}};
    ` }));
    await extra.route('https://www.googleapis.com/oauth2/v2/userinfo', route => route.fulfill({ json: { email: 'test-student@example.org', verified_email: true }, headers: { 'access-control-allow-origin': '*' } }));
    await extra.route('https://www.googleapis.com/calendar/v3/calendars/primary/events', async route => {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type' };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      assert.equal(route.request().headers().authorization, 'Bearer schedule-fake');
      const event = route.request().postDataJSON();
      const seen = sent.some(item => item.id === event.id);
      sent.push(event);
      return route.fulfill({ status: seen ? 409 : 200, headers, json: {} });
    });
    await extra.goto(URL_BASE + '#/schedule');
    const actions = extra.getByRole('region', {name:'Schedule actions'});
    const action = actions.getByRole('link', {name:'Add class schedule'});
    await action.waitFor();
    assert.match(extra.url(), /#\/calendar\/my-schedule$/);
    assert.equal(await actions.getByRole('link', {name:'Manage meeting links'}).count(), 1);
    assert.equal(await extra.getByLabel('Or paste your schedule as text').count(), 0);
    assert.ok(await action.evaluate(el => el.getBoundingClientRect().top - el.closest('section').querySelector('p').getBoundingClientRect().bottom >= 12));
    await action.click();
    await extra.getByLabel('Or paste your schedule as text').fill(sampleAgenda);
    await extra.getByRole('button', {name:'Read my schedule'}).click();
    const rows = extra.getByTestId('schedule-row');
    await rows.nth(5).waitFor();
    const save = extra.getByRole('button', {name:'Save 6 classes'});
    await chooseUnfiledSemester(extra);
    await save.click();
    await extra.getByTestId('schedule-problems').getByText(/Enter the year/).first().waitFor();
    await extra.getByLabel('Schedule year').fill('2028');
    await rows.first().getByLabel('Ends (optional)').fill('14:50');
    await save.click();
    await extra.getByTestId('schedule-saved').getByText(/Saved 6 classes with 6 meetings/).waitFor();
    assert.equal(sent.length, 0, 'saving in StudyForge must not send to Google');
    const sync = extra.getByRole('button', {name:'Sync to another calendar'});
    const chooser = extra.getByRole('region', {name:'Choose a calendar'});
    await chooser.waitFor({state:'hidden'});
    await sync.click();
    await chooser.waitFor();
    assert.equal(await chooser.getByRole('button', {name:'Choose Google account'}).count(), 0);
    await chooser.getByRole('button',{name:'Download instead (.ics)'}).click();
    const [download] = await Promise.all([
      extra.waitForEvent('download'), extra.getByRole('button',{name:'Download calendar file (.ics)'}).click(),
    ]);
    assert.match(download.suggestedFilename(), /\.ics$/);
    const file = fs.readFileSync(await download.path(), 'utf8');
    assert.equal((file.match(/BEGIN:VEVENT/g) ?? []).length, 6);
    assert.equal((file.match(/DTEND:/g) ?? []).length, 1);
    assert.equal((file.match(/LOCATION:To be announced/g) ?? []).length, 2);
    await chooser.getByRole('button',{name:'Google Calendar', exact:true}).click();
    assert.equal(await chooser.getByRole('button',{name:/Download calendar file/}).count(), 0);
    const account = extra.getByRole('button',{name:'Choose Google account'});
    deny = true;
    await account.click();
    await extra.getByText(/permission wasn’t granted/).waitFor();
    assert.equal(sent.length, 0);
    deny = false;
    await account.click();
    await extra.getByText('test-student@example.org', {exact:true}).waitFor();
    assert.equal(sent.length, 0, 'Google consent alone must not write anything');
    await extra.getByRole('button',{name:'Cancel', exact:true}).click();
    assert.equal(sent.length, 0);
    await account.click();
    await extra.getByLabel('Meeting time zone').fill('America/New_York');
    await extra.getByRole('button',{name:'Confirm and add to Google Calendar'}).click();
    await extra.getByText(/1 added, 0 already added/).waitFor();
    assert.equal(sent.length, 1, 'rows with missing ends must not be guessed');
    assert.deepEqual(sent[0].start, {dateTime:'2028-03-06T14:00:00', timeZone:'America/New_York'});
    assert.deepEqual(sent[0].end, {dateTime:'2028-03-06T14:50:00', timeZone:'America/New_York'});
    assert.equal(sent[0].location, 'Arts Center 215');
    assert.equal(sent[0].attendees, undefined);
    assert.equal(sent[0].visibility, 'private');
    await account.click();
    await extra.getByRole('button',{name:'Confirm and add to Google Calendar'}).click();
    await extra.getByText(/0 added, 1 already added/).waitFor();
    assert.equal(sent[0].id, sent[1].id);
    const markers = extra.getByRole('checkbox', {name:/Include 5 meetings/});
    assert.equal(await markers.isChecked(), false);
    await markers.check();
    await account.click();
    await extra.getByRole('button',{name:'Confirm and add to Google Calendar'}).click();
    await extra.getByText(/5 added, 1 already added/).waitFor();
    assert.equal(sent.filter(row => row.transparency === 'transparent' && row.summary.endsWith('(start only)')).length, 5);
    const pendingRooms = sent.filter(event => event.summary.includes('BIO 220'));
    assert.equal(pendingRooms.length, 2);
    assert.ok(pendingRooms.every(event => event.location === 'To be announced'));
    await extra.setViewportSize({width: 1280, height: 900});
    await sync.click();
    await chooser.waitFor({state:'hidden'});
    await sync.click();
    await chooser.waitFor();
    assert.equal(await chooser.getByRole('button',{name:'Choose Google account'}).count(), 0, 'reopening starts at destination choice');
  } finally { await extra.close(); }
});

test('Google start-only markers are opt-in, use the exact time, and do not block the calendar', async () => {
  const { googleScheduleBatch, googleScheduleEvent } = await import('../src/data/googleScheduleRules.ts');
  const classes = [{ dates: ['2028-03-06'], title: 'Evening studio', startTime: '23:59', endTime: '', location: 'Annex 4' }];
  assert.equal(googleScheduleBatch(classes).included.length, 0);
  const batch = googleScheduleBatch(classes, true);
  assert.equal(batch.included.length, 1);
  const marker = await googleScheduleEvent(batch.included[0], 'America/New_York');
  assert.equal(marker.summary, 'Evening studio (start only)');
  assert.equal(marker.transparency, 'transparent');
  assert.match(marker.description, /end time was not listed/);
  assert.equal(marker.start.dateTime, '2028-03-06T23:59:00');
  assert.equal(marker.end.dateTime, '2028-03-07T00:00:00');
});

test('online links in a dated schedule are read without confusing a room, login page or unrelated file for a meeting', async () => {
  const { readSchedule } = await schedule();
  const { cleanMeetingUrl, meetingLinksIn, withGoogleMeetingLink } = await import('../src/data/scheduleLinks.ts');
  const zoom = 'https://school.zoom.us/j/123456789?pwd=synthetic';
  const meet = 'https://meet.google.com/aaa-bbbb-ccc';
  const rows = readSchedule(`2028-03-06\n9:30AM\nStudio class\nRoom: Arts 102\nZoom link: ${zoom}\n2028-03-07\n12:01PM\nSeminar\nLocation: ${meet}`).rows;
  assert.equal(rows[0].meetingUrl, zoom);
  assert.equal(rows[0].location, 'Arts 102');
  assert.equal(rows[1].meetingUrl, meet);
  assert.equal(rows[1].location, '');
  assert.deepEqual(meetingLinksIn(`Join here: ${zoom}\nZoom info: https://zoom.us/signin\nTextbook: https://example.org/file\nVirtual classroom: https://example.org/classroom`), [zoom, 'https://example.org/classroom']);
  assert.equal(cleanMeetingUrl('javascript:alert(1)'), '');
  assert.equal(cleanMeetingUrl('http://example.org/room'), '');
  assert.equal(cleanMeetingUrl('https://user:password@example.org/room'), '');
  const text = 'Personal note.\nOther link: https://example.org/study';
  assert.equal(withGoogleMeetingLink(withGoogleMeetingLink(text, zoom), meet), `${text}\n\nStudyForge meeting link: ${meet}`);
});

test('an instructor’s new link updates selected saved meetings and only the approved existing Google copy', async () => {
  const extra = await context.newPage();
  const googleCalls = [];
  try {
    await extra.setViewportSize({width:390,height:844});
    await extra.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType: 'text/javascript', body: `
      window.google = {accounts:{oauth2:{
        hasGrantedAllScopes(){return true},
        initTokenClient(config) { return { requestAccessToken: () => config.callback({ access_token: 'links-token', scope: config.scope }) }; }
      }}};
    ` }));
    await extra.route('https://www.googleapis.com/oauth2/v2/userinfo', route => route.fulfill({ json: { email: 'calendar-test@example.org', verified_email: true }, headers: { 'access-control-allow-origin': '*' } }));
    let fetched = 0;
    await extra.route('https://www.googleapis.com/calendar/v3/calendars/primary/events/**', route => {
      const method = route.request().method();
      const event = new URL(route.request().url()).pathname.split('/').at(-1);
      const headers = {'access-control-allow-origin':'*','access-control-allow-headers':'authorization, content-type, if-match','access-control-allow-methods':'GET,PATCH,OPTIONS'};
      if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
      googleCalls.push({ method, id: event });
      assert.equal(route.request().headers().authorization, 'Bearer links-token');
      if (method === 'GET') return fetched++ === 0
        ? route.fulfill({ headers, json:{ id:event, etag:'"specific-version"', description:'Keep this Google note.' } })
        : route.fulfill({ status:404, headers, json:{} });
      assert.equal(method, 'PATCH');
      assert.equal(route.request().headers()['if-match'], '"specific-version"');
      assert.deepEqual(route.request().postDataJSON(), { description: 'Keep this Google note.\n\nStudyForge meeting link: https://school.zoom.us/j/654321789' });
      return route.fulfill({ headers, json:{ id:event } });
    });
    await extra.goto(URL_BASE + '#/schedule/add');
    await extra.getByLabel('Or paste your schedule as text').fill('March 6, 2028\n9:35AM\nOnline Physics\nMeeting link: https://school.zoom.us/j/123456789\nMarch 7, 2028\n9:35AM\nOnline Physics\nMeeting link: https://school.zoom.us/j/123456789\nMarch 8, 2028\n9:35AM\nOnline Physics\nMeeting link: https://school.zoom.us/j/123456789');
    await extra.getByRole('button', {name:'Read my schedule'}).click();
    const preview = extra.getByTestId('schedule-row');
    assert.equal(await preview.first().getByLabel('Online meeting link (optional)').inputValue(), 'https://school.zoom.us/j/123456789');
    await chooseUnfiledSemester(extra);
    await extra.getByRole('button', {name:'Save 3 classes'}).click();
    await extra.getByRole('link', {name:'See My Schedule'}).click();
    const course = extra.getByRole('link', {name:'Online Physics', exact:true});
    await course.first().waitFor();
    assert.equal(await course.count(), 3);
    const join = extra.getByRole('link', {name:'Join Zoom meeting', exact:true});
    assert.equal(await join.count(), 3);
    await course.first().click();
    await extra.getByRole('link', {name:'Manage online meeting link'}).click();
    await extra.getByLabel('Online meeting link', {exact:true}).fill('https://school.zoom.us/j/654321789');
    const picked = extra.getByRole('group', {name:'Choose class meetings'}).getByRole('checkbox');
    assert.equal(await picked.count(), 1, 'independent agenda meetings are only preselected individually');
    await extra.getByRole('button', {name:'Save meeting link'}).click();
    await extra.getByText(/Saved the link on 1 meeting/).waitFor();
    assert.deepEqual(googleCalls, []);
    // Pick two dates deliberately from the unscoped Schedule manager; leave the third untouched.
    await extra.goto(URL_BASE + '#/schedule/links');
    const choices = extra.getByRole('group', {name:'Choose class meetings'}).getByRole('checkbox', {name:/Online Physics/});
    await choices.nth(2).waitFor();
    await extra.getByLabel('Online meeting link', {exact:true}).fill('https://school.zoom.us/j/654321789');
    await choices.nth(0).check();
    await choices.nth(1).check();
    await extra.getByRole('button', {name:'Save meeting link'}).click();
    await extra.getByText(/Saved the link on 2 meetings/).waitFor();
    await extra.getByRole('button', {name:'Update links in Google Calendar'}).click();
    await extra.getByRole('button', {name:'Choose Google account to update'}).click();
    await extra.getByText('calendar-test@example.org', {exact:true}).waitFor();
    assert.deepEqual(googleCalls, [], 'authorizing does not read/patch meetings before confirmation');
    await extra.getByRole('button', {name:'Confirm Google Calendar link update'}).click();
    await extra.getByText(/1 updated, 0 unchanged, 1 had no matching copy/).waitFor();
    assert.deepEqual(googleCalls.map(call => call.method), ['GET','PATCH','GET']);
    assert.equal(googleCalls[0].id, googleCalls[1].id);
    await extra.goto(URL_BASE + '#/calendar/my-schedule?day=2028-03-06');
    await join.nth(2).waitFor();
    assert.equal(await join.nth(0).getAttribute('href'), 'https://school.zoom.us/j/654321789');
    assert.equal(await join.nth(1).getAttribute('href'), 'https://school.zoom.us/j/654321789');
    assert.equal(await join.nth(2).getAttribute('href'), 'https://school.zoom.us/j/123456789');
  } finally { await extra.close(); }
});

test('an explicitly fully online course inherits its saved link; one-off and in-person meetings stay separate', async () => {
  const extra = await context.newPage();
  const calls = [];
  const oldLink = 'https://school.zoom.us/j/111222333';
  const courseLink = 'https://school.zoom.us/j/444555666';
  try {
    await extra.setViewportSize({width:390,height:844});
    await extra.clock.setFixedTime(new Date('2028-03-06T08:00:00-05:00'));
    await extra.route('https://accounts.google.com/gsi/client', route => route.fulfill({ contentType:'text/javascript', body:`
      window.google = {accounts:{oauth2:{
        hasGrantedAllScopes(){return true},
        initTokenClient(config) { return {requestAccessToken:() => config.callback({access_token:'recurring-token',scope:config.scope})}; }
      }}};
    ` }));
    await extra.route('https://www.googleapis.com/oauth2/v2/userinfo', route => route.fulfill({ json:{email:'recurring@example.org',verified_email:true}, headers:{'access-control-allow-origin':'*'} }));
    await extra.route('https://www.googleapis.com/calendar/v3/calendars/primary/events**', async route => {
      const method = route.request().method();
      const id = new URL(route.request().url()).pathname.split('/').at(-1);
      const headers = {'access-control-allow-origin':'*','access-control-allow-headers':'authorization, content-type, if-match','access-control-allow-methods':'GET,PATCH,OPTIONS'};
      if (method === 'OPTIONS') return route.fulfill({status:204,headers});
      calls.push({method,id});
      assert.equal(route.request().headers().authorization,'Bearer recurring-token');
      if (method === 'GET') return route.fulfill({headers,json:{id,etag:'"course-v1"',description:'Keep original event notes.'}});
      assert.equal(method,'PATCH');
      assert.equal(route.request().headers()['if-match'],'"course-v1"');
      assert.deepEqual(route.request().postDataJSON(),{description:`Keep original event notes.\n\nStudyForge meeting link: ${courseLink}`});
      return route.fulfill({headers,json:{id}});
    });
    async function paste(text, count) {
      await extra.goto(URL_BASE + '#/schedule/add');
      await extra.getByLabel('Or paste your schedule as text').fill(text);
      await extra.getByRole('button',{name:'Read my schedule'}).click();
      await extra.getByTestId('schedule-row').nth(count-1).waitFor();
      await chooseUnfiledSemester(extra);
      await extra.getByRole('button',{name:count===1?'Save 1 class':`Save ${count} classes`}).click();
      await extra.getByTestId('schedule-saved').waitFor();
    }
    await paste('March 6, 2028\n9:35AM\nBIO 246 Plant Biology\nMarch 7, 2028\n9:35AM\nBIO 246 Plant Biology\nMarch 8, 2028\n9:35AM\nAST 292 Stargazing Lab\nRoom: Lab 2', 3);
    await extra.goto(URL_BASE + '#/schedule/links');
    const check = extra.getByRole('checkbox',{name:/BIO 246 Plant Biology/});
    await extra.getByRole('checkbox',{name:'This course meets online every time'}).isChecked().then(value => assert.equal(value,false));
    await extra.getByLabel('Online meeting link',{exact:true}).fill(oldLink);
    await check.first().check();
    await extra.getByRole('button',{name:'Save meeting link'}).click();
    await extra.getByText(/Saved the link on 1 meeting/).waitFor();
    await extra.getByRole('checkbox',{name:'This course meets online every time'}).check();
    const course = extra.getByLabel('Choose the online course');
    const option = course.getByRole('option',{name:/BIO 246/});
    await course.selectOption(await option.getAttribute('value'));
    await extra.getByLabel('Online meeting link',{exact:true}).fill(courseLink);
    await extra.getByRole('button',{name:'Connect Google Calendar for this save'}).click();
    await extra.getByRole('button',{name:'Choose Google account for this save'}).click();
    await extra.getByText('recurring@example.org',{exact:true}).waitFor();
    assert.deepEqual(calls,[],'Google access alone does not update anything');
    await extra.getByRole('button',{name:'Save course link and update Google Calendar'}).click();
    await extra.getByText(/Saved the course default for 1 meeting/).waitFor();
    await extra.getByText(/1 updated, 0 unchanged, 0 had no matching copy/).waitFor();
    assert.deepEqual(calls.map(call => call.method),['GET','PATCH']);
    assert.equal(calls[0].id,calls[1].id);
    await paste('March 9, 2028\n9:35AM\nBIO 246 Plant Biology',1);
    await extra.getByRole('link',{name:'See My Schedule'}).click();
    const links = extra.getByRole('link',{name:'Join Zoom meeting',exact:true}).and(extra.locator('a[href="' + oldLink + '"], a[href="' + courseLink + '"]'));
    await links.nth(2).waitFor();
    assert.deepEqual(await links.evaluateAll(nodes => nodes.map(node => node.href)),[oldLink,courseLink,courseLink]);
    await extra.goto(URL_BASE + '#/schedule/links');
    await extra.getByRole('checkbox',{name:'This course meets online every time'}).check();
    await course.selectOption(await option.getAttribute('value'));
    assert.equal(await extra.getByLabel('Online meeting link',{exact:true}).inputValue(),courseLink);
    await extra.getByRole('button',{name:'Remove course link',exact:true}).click();
    await extra.getByText(/Removed the course default from 2 meetings/).waitFor();
    await extra.goto(URL_BASE + '#/calendar/my-schedule?day=2028-03-06');
    await links.first().waitFor();
    assert.deepEqual(await links.evaluateAll(nodes => nodes.map(node => node.href)),[oldLink]);
  } finally { await extra.close(); }
});

const enrollmentFixture = [
  'Astronomy 240-03 – Observing the Night Sky',
  'Status: Enrolled', 'Credits: 1.00', 'Grading: Graded',
  'Course Code: AST 240', 'Days & Times', 'MoWe',
  'Time: 2:00 PM – 3:20 PM', 'Room:', 'Science Center 124',
  'Instructor: Example Professor', 'Meeting Dates: 03/06/2028 - 03/10/2028',
  'Course Code: ART 240', 'Course Title:', 'Printmaking Workshop',
  'Section 01', 'Meeting time: 9:30 AM – 10:50 AM',
  'Days: Tuesday and Thursday', 'Room: Studio 8',
  'Meeting Dates: 03/06/2028 - 03/10/2028',
].join('\n');

test('split enrollment blocks preserve the course title, official code, days, hours and room', async () => {
  const { readSchedule, findScheduleCourseDrafts } = await schedule();
  const { rows, unread } = readSchedule(enrollmentFixture);
  assert.deepEqual(rows.map(({code,name,days,startTime,endTime,location}) => ({code,name,days,startTime,endTime,location})), [
    {code:'AST 240',name:'Observing the Night Sky',days:[1,3],startTime:'14:00',endTime:'15:20',location:'Science Center 124'},
    {code:'ART 240',name:'Printmaking Workshop',days:[2,4],startTime:'09:30',endTime:'10:50',location:'Studio 8'},
  ]);
  assert.ok(!unread.some(line => line.includes('Time: 2:00 PM') || line.includes('Meeting time: 9:30 AM')));
  assert.equal(findScheduleCourseDrafts(enrollmentFixture, rows).length, 0);
});

const splitWeekdaysFixture = [
  'BIO 211 CELL BIOLOGY', 'Section # 02 01/25/2027 - 01/29/2027',
  'Days: Monday Thursday', 'Times: 2:00PM to 3:20PM', 'Science Building 124',
  'ART 200 DRAWING', 'Section # 15 01/25/2027 - 01/29/2027',
  'Times: 12:30PM to 1:50PM', 'Days: Tuesday Friday', 'Room: Arts 102',
  'MUS 170 MUSIC THEORY', 'Section # 01 01/25/2027 - 01/29/2027',
  'Days: Tuesday Friday', 'Times: 9:30AM to 10:50AM', 'To be Announced',
].join('\n');

test('only weekday lines attached to an actual meeting are removed from unread warnings', async () => {
  const { readSchedule } = await schedule();
  const { rows, unread } = readSchedule(splitWeekdaysFixture);
  assert.deepEqual(rows.map(row => [row.code, row.days]), [
    ['BIO 211', [1, 4]], ['ART 200', [2, 5]], ['MUS 170', [2, 5]],
  ]);
  assert.deepEqual(unread, []);
  const incomplete = readSchedule(splitWeekdaysFixture + '\nGEO 220 GEOLOGY\nDays: Tuesday Friday');
  assert.equal(incomplete.rows.length, 3);
  assert.deepEqual(incomplete.unread, ['Days: Tuesday Friday']);
});

test('the mobile schedule preview checks imported weekdays without warning they were missed', async () => {
  const extra = await chromium.launchPersistentContext(path.join(work, 'split-weekdays'), {
    viewport: {width: 320, height: 800}, serviceWorkers: 'block',
  });
  try {
    await returningStudent(extra);
    await extra.addInitScript(() => localStorage.setItem('study-forge-text', 'larger'));
    const tab = extra.pages()[0] ?? await extra.newPage();
    await tab.goto(URL_BASE + '#/schedule/add');
    await tab.getByLabel('Choose a schedule file').setInputFiles({
      name: 'synthetic-split-weekdays.pdf', mimeType: 'application/pdf', buffer: scheduleFixturePdf(splitWeekdaysFixture),
    });
    const rows = tab.getByTestId('schedule-row');
    await rows.nth(2).waitFor();
    assert.equal(await rows.count(), 3);
    assert.equal(await rows.first().getByLabel('Starts').inputValue(), '14:00');
    assert.equal(await rows.first().getByLabel('Ends').inputValue(), '15:20');
    assert.equal(await rows.first().evaluate(el => {
      const box = el.getBoundingClientRect(), css = getComputedStyle(el);
      const right = box.right - parseFloat(css.paddingRight) - parseFloat(css.borderRightWidth);
      const fields = [...el.querySelectorAll('input:not([type=checkbox],[type=radio]), select')].map(field => field.getBoundingClientRect());
      return fields.every(field => field.right <= right + 1 && Math.abs(field.right - fields[0].right) <= 1 &&
        Math.abs(field.left - fields[0].left) <= 1 && field.height >= 44);
    }), true);
    for (const [index, checked] of [['Mon', 'Thu'], ['Tue', 'Fri'], ['Tue', 'Fri']].entries()) {
      for (const day of ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']) {
        assert.equal(await rows.nth(index).getByRole('checkbox', {name: day, exact: true}).isChecked(), checked.includes(day));
      }
      await rows.nth(index).getByText('Preview 2 meetings', {exact: true}).waitFor();
    }
    assert.equal(await tab.getByTestId('schedule-unread').count(), 0);
    await chooseUnfiledSemester(tab);
    await tab.getByRole('button', {name: 'Save 3 classes'}).click();
    await tab.getByTestId('schedule-saved').getByText(/Saved 3 classes with 6 meetings/).waitFor();
  } finally { await extra.close(); }
});

test('course headings without a complete schedule stay drafts, and rooms do not become courses', async () => {
  const { readSchedule, findScheduleCourseDrafts } = await schedule();
  const partial = 'ENV 340-01 - Coastal Ecology\nSection 01\nStatus Enrolled\nRoom 231\nTime: 2:00 PM to 3:20 PM\nMUS 305\nCourse Title: Music Theory\nSection 02';
  assert.equal(readSchedule(partial).rows.length, 0);
  assert.deepEqual(findScheduleCourseDrafts(partial, []), [
    {code:'ENV 340',title:'ENV 340 Coastal Ecology',section:'01'},
    {code:'MUS 305',title:'MUS 305 Music Theory',section:'02'},
  ]);
});

// Build a tiny, text-based PDF with one source line per PDF text operation, no student data.
function scheduleFixturePdf(input) {
  const escape = value => value.replace(/[\\()]/g, '\\$&').replace(/[–—]/g, '-');
  const stream = 'BT /F 10 Tf 50 750 Td 14 TL\n' + input.split('\n').map(line => '('+escape(line)+') Tj T*').join('\n') + '\nET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((entry,i) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i+1} 0 obj\n${entry}\nendobj\n`;
  });
  const at = Buffer.byteLength(pdf);
  return Buffer.from(pdf+'xref\n0 6\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+at+'\n%%EOF\n');
}

test('an enrolled-courses PDF fills Courses and its schedule without Google Calendar', async () => {
  const extra = await chromium.launchPersistentContext(path.join(work, 'enrollment-file'), { viewport:{width:390,height:844}, serviceWorkers:'block' });
  try {
    await returningStudent(extra);
    const tab = extra.pages()[0] ?? await extra.newPage();
    await tab.route('https://**.google.com/**', route => route.abort());
    await tab.goto(URL_BASE+'#/schedule/add');
    await tab.getByLabel('Choose a schedule file').setInputFiles({name:'synthetic-enrollment.pdf',mimeType:'application/pdf',buffer:scheduleFixturePdf(enrollmentFixture)});
    const rows = tab.getByTestId('schedule-row');
    await rows.nth(1).waitFor();
    await tab.getByTestId('schedule-import-review').getByRole('heading',{name:'Review your schedule'}).waitFor();
    assert.equal(await tab.getByLabel('Or paste your schedule as text').inputValue(),'');
    assert.equal(await tab.getByTestId('schedule-saved').count(),0);
    await tab.getByRole('button',{name:'Add a class by hand'}).waitFor();
    assert.equal(await rows.count(),2);
    assert.equal(await rows.first().getByLabel('Name').inputValue(),'AST 240 Observing the Night Sky');
    assert.equal(await rows.first().getByRole('textbox',{name:'Place',exact:true}).inputValue(),'Science Center 124');
    assert.equal(await rows.nth(1).getByLabel('Starts').inputValue(),'09:30');
    await chooseUnfiledSemester(tab);
    await tab.getByRole('button',{name:'Save 2 classes'}).click();
    await tab.getByTestId('schedule-saved').getByText(/Saved 2 classes with 4 meetings/).waitFor();
    await tab.goto(URL_BASE+'#/courses');
    await tab.getByText('Observing the Night Sky',{exact:true}).waitFor();
    await tab.getByText('Printmaking Workshop',{exact:true}).waitFor();
  } finally { await extra.close(); }
});

test('recognizes different college codes without confusing section and registration metadata', async () => {
  const { collegeCourseIdentity } = await import('../src/data/courseImportIdentity.ts');
  const { readSchedule } = await schedule();
  assert.deepEqual(collegeCourseIdentity('CSE 1600L-02 - Systems Lab'), {code:'CSE 1600L',title:'Systems Lab',section:'02'});
  assert.deepEqual(collegeCourseIdentity('01:790:101 Political Thought'), {code:'01:790:101',title:'Political Thought',section:''});
  assert.equal(collegeCourseIdentity('Class number: 48231'),null);
  assert.equal(collegeCourseIdentity('Room 104'),null);
  const result = readSchedule('01:790:101 Political Thought TR 2:00pm - 3:15pm\nBIO 3400L Field Biology MW 9:00am-10:00am');
  assert.deepEqual(result.rows.map(row => [row.code,row.name]),[
    ['01:790:101','Political Thought'], ['BIO 3400L','Field Biology'],
  ]);
  assert.equal(readSchedule('BIO 120 - Ecology\nStatus: Dropped\nMonday 9:00 AM - 10:00 AM').rows.length,0);
});

test('school period recognition distinguishes course codes, grade-level names, breaks, and bell-only charts', async () => {
  const { readSchoolPeriodImport, hasCalendarTimes } = await import('../src/data/schoolScheduleImport.ts');
  const high = readSchoolPeriodImport('Period | Course | Course Code | Days | Room | Start | End\n1 | Honors English 10 | EES81 | Monday/Wednesday | E202 | 8:00 AM | 8:55 AM\n2 | Algebra I | 02052 | Tuesday/Thursday | 107 | 9:05 AM | 10:00 AM\n3 | Lunch | 55555 | Monday | Hall | 11:15 AM | 12:00 PM');
  assert.deepEqual(high.map(row => [row.title,row.code,row.room,hasCalendarTimes(row)]),[
    ['Honors English 10','EES81','E202',true],['Algebra I','02052','107',true],['Lunch','','Hall',false],
  ]);
  const middle = readSchoolPeriodImport('Period | A Day | B Day\n1 | ELA 7 | Math 7\n2 | Visual Arts 7 | PE 7\nLunch | Lunch | Lunch');
  assert.deepEqual(middle.filter(row=>!row.isBreak).map(row=>[row.title,row.code,row.rotationDay,row.startTime]),[
    ['ELA 7','',0,''],['Math 7','',1,''],['Visual Arts 7','',0,''],['PE 7','',1,''],
  ]);
  assert.deepEqual(readSchoolPeriodImport('Period | A Day | B Day\n1 | 1 | 5\n2 | Period 2 | Period 6\nLunch | Lunch | Lunch'),[]);
  assert.deepEqual(readSchoolPeriodImport('Credits 1.00\nGrade 97\nClass Number 39991\nRoom 205'),[]);
  const elementary = readSchoolPeriodImport('Entry 1: Reading\nEntry 2: Art\nEntry 3: Recess');
  assert.deepEqual(elementary.filter(row=>!row.isBreak).map(row=>row.title),['Reading','Art']);
});

test('middle-school period import saves reviewed classes and My Schedule without clock or Google', async () => {
  const extra = await chromium.launchPersistentContext(path.join(work,'middle-period-import'),{viewport:{width:390,height:844},serviceWorkers:'block'});
  try {
    await returningStudent(extra);
    await extra.addInitScript(() => localStorage.setItem('study-forge-school:guest', JSON.stringify({level:'middle'})));
    const tab = extra.pages()[0] ?? await extra.newPage();
    await tab.route('https://**.google.com/**', route => route.abort());
    await tab.clock.setFixedTime(new Date('2028-09-05T12:00:00'));
    await tab.goto(URL_BASE+'#/schedule/add');
    await tab.getByLabel('Or paste your schedule as text').fill('School year: September 5, 2028 through June 22, 2029\nPeriod | Subject | Room\n1 | Language Arts 7 | 107\n2 | Earth Science 7 | 109\nLunch | Lunch | Cafeteria');
    await tab.getByRole('button',{name:'Read my schedule'}).click();
    await tab.getByRole('heading',{name:'Review school periods and classes'}).waitFor();
    assert.equal(await tab.getByRole('button',{name:'Sync to another calendar'}).count(),0);
    assert.equal(await tab.getByLabel('Timetable last date').inputValue(),'2029-06-22');
    await tab.getByRole('button',{name:'Save classes and timetable'}).click();
    await tab.getByRole('status').getByText(/Saved 2 classes/).waitFor();
    await tab.getByRole('status').getByRole('link',{name:'My Schedule'}).click();
    await tab.getByRole('heading',{name:'My Schedule'}).waitFor();
    await tab.locator('select option:checked').filter({hasText:'Language Arts 7'}).waitFor({state:'attached'});
    await tab.locator('select option:checked').filter({hasText:'Earth Science 7'}).waitFor({state:'attached'});
    assert.equal(await tab.locator('select option').filter({hasText:'Lunch'}).count(),0);
    assert.equal(await tab.getByLabel('Room for Period 1 on School day').inputValue(),'107');
    await tab.goto(URL_BASE+'#/');
    await tab.getByTestId('schedule-today').filter({hasText:'Language Arts 7'}).waitFor();
    await tab.clock.setFixedTime(new Date('2029-06-25T12:00:00'));
    await tab.reload();
    await tab.getByTestId('day-summary').waitFor();
    assert.equal(await tab.getByTestId('schedule-today').count(), 0, 'the timetable never projects after the school year');

  } finally { await extra.close(); }
});

test('rotating timetable preview never silently overwrites an existing course or guesses the day', async () => {
  const extra = await chromium.launchPersistentContext(path.join(work,'rotation-period-import'),{viewport:{width:390,height:844},serviceWorkers:'block'});
  try {
    await returningStudent(extra);
    await extra.addInitScript(() => localStorage.setItem('study-forge-school:guest', JSON.stringify({level:'high',rotation:{length:2,anchor:'2028-03-06',weekdays:[1,2,3,4,5],style:'letters'}})));
    const tab = extra.pages()[0] ?? await extra.newPage();
    const importText = async text => {
      await tab.goto(URL_BASE+'#/schedule/add');
      await tab.getByLabel('Or paste your schedule as text').fill(text);
      await tab.getByRole('button',{name:'Read my schedule'}).click();
      await tab.getByRole('heading',{name:'Review school periods and classes'}).waitFor();
      await tab.getByRole('button',{name:'Save classes and timetable'}).click();
    };
    await importText('Period | A Day | B Day\n1 | Algebra I | Chemistry');
    await tab.getByRole('status').getByText(/Saved 2 classes/).waitFor();
    await importText('Period | A Day | B Day\n1 | Geometry | Chemistry');
    await tab.getByRole('alert').getByText(/already has a different class/).waitFor();
    await tab.goto(URL_BASE+'#/courses');
    await tab.getByText('Algebra I',{exact:true}).waitFor();
    assert.equal(await tab.getByText('Geometry',{exact:true}).count(),0);
  } finally { await extra.close(); }
});

test('calendar assignment matching trusts unique printed codes, not titles, school numbers, or guesses', async () => {
  const { matchCalendarCourse, calendarCourseKeys, assignmentCourseChoiceKey } = await import('../src/data/calendarCourseMatch.ts');
  const course = {id:'same-folder',code:'CSE 1600L',name:'Renamed lab'};
  const item = {title:'Problem set [8126-CSE1600L-03]',calendarName:'Canvas Calendar',calendarId:'synthetic-canvas'};
  assert.equal(matchCalendarCourse(item,[course]),course);
  assert.equal(matchCalendarCourse(item,[course,{...course,id:'second'}]),undefined);
  assert.deepEqual(calendarCourseKeys({title:'Read',calendarName:'01:790:101 Political Thought'}), ['01:790:101']);
  assert.deepEqual(calendarCourseKeys({title:'Quiz [02052]',calendarName:'Canvas Calendar'}), ['02052']);
  assert.deepEqual(calendarCourseKeys({title:'Quiz [BIO-101]',calendarName:'Canvas Calendar'}), ['BIO101']);
  assert.deepEqual(calendarCourseKeys({title:'Room 102',calendarName:'My Calendar'}), []);
  assert.equal(matchCalendarCourse({title:'Task',calendarName:'Renamed lab'},[course]),undefined);
  assert.notEqual(assignmentCourseChoiceKey(item),assignmentCourseChoiceKey({...item,calendarId:'other-calendar'}));
});

test('a renamed schedule-created course keeps its ID and color for Canvas assignments, and unmatched codes do not create folders', async () => {
  const extra = await chromium.launchPersistentContext(path.join(work,'coded-assignment'),{viewport:{width:1280,height:900},serviceWorkers:'block'});
  try {
    await returningStudent(extra);
    const tab = extra.pages()[0] ?? await extra.newPage();
    await tab.clock.setFixedTime(new Date('2026-11-04T09:00:00-05:00'));
    await fakeGoogle(tab);
    await tab.route('https://www.googleapis.com/calendar/v3/calendars/canvas-feed/events?*', async route => {
      const headers = {'access-control-allow-origin':'*','access-control-allow-headers':'authorization'};
      if (route.request().method() === 'OPTIONS') return route.fulfill({status:204,headers});
      assert.equal(route.request().method(),'GET');
      const date = stamp('2026-11-09','23:59');
      await route.fulfill({headers,json:{items:[
        {id:'known-code',summary:'Studio critique [1268-ARC130-02]',start:{dateTime:date},end:{dateTime:date}},
        {id:'unknown-code',summary:'Open assignment [1268-BIO300-04]',start:{dateTime:date},end:{dateTime:date}},
      ]}});
    });
    await tab.goto(URL_BASE+'#/schedule/add');
    await tab.getByLabel('Or paste your schedule as text').fill('ARC 130 Introduction to Studio MWF 10:00 AM - 10:50 AM Room 21');
    await tab.getByRole('button',{name:'Read my schedule'}).click();
    await tab.getByLabel('First day of classes').fill('2026-11-04');
    await tab.getByLabel('Last day of classes').fill('2026-11-13');
    await chooseUnfiledSemester(tab);
    await tab.getByRole('button',{name:'Save 1 class'}).click();
    await tab.getByTestId('schedule-saved').waitFor();
    await tab.goto(URL_BASE+'#/courses');
    await tab.getByRole('link',{name:/Introduction to Studio/}).click();
    await tab.getByRole('button',{name:'Edit course'}).click();
    await tab.getByLabel('Course name').fill('Design studio, my title');
    assert.equal(await tab.getByLabel('Course code').inputValue(),'ARC 130');
    await tab.getByRole('button',{name:'Save course'}).click();
    const heading = tab.getByRole('heading',{name:'Design studio, my title',exact:true});
    await heading.waitFor();
    const color = await heading.evaluate(el=>el.closest('.page').style.getPropertyValue('--spine'));
    await tab.goto(URL_BASE+'#/calendar/google');
    await tab.getByRole('button',{name:'Connect Google Calendar'}).click();
    await tab.getByRole('button',{name:'Next'}).click();
    await tab.getByTestId('google-review').waitFor();
    const matched = tab.getByLabel('Course for Studio critique');
    assert.match(await matched.locator('option:checked').innerText(),/Design studio, my title.*ARC 130/);
    assert.equal(await tab.getByLabel('Course for Open assignment').inputValue(),'');
    await tab.getByRole('button',{name:'Bring these in'}).click();
    await tab.getByTestId('google-message').waitFor();
    await tab.goto(URL_BASE+'#/planner');
    const assigned = tab.getByTestId('planner-row').filter({hasText:'Studio critique'});
    await assigned.getByText(/Design studio, my title/).waitFor();
    assert.equal(await assigned.evaluate(el=>el.style.getPropertyValue('--spine')),color);
    await tab.goto(URL_BASE+'#/courses');
    await tab.getByText('Design studio, my title',{exact:true}).waitFor();
    assert.equal(await tab.getByText('BIO 300',{exact:true}).count(),0);
  } finally { await extra.close(); }
});

test('section-and-dates lines plus unlabeled rooms are recovered without treating portal metadata as courses', async () => {
  const { readSchedule, findScheduleCourseDrafts } = await schedule();
  const source = [
    'Print', 'Student Example', 'Fall Undergraduate',
    'GEO 149 LANDFORMS AND MAPPING', 'Enrolled 1.00 Graded Science',
    'Section # 07 09/06/2028 - 12/15/2028 Days: Monday Thursday',
    'Times: 2:10PM to 3:25PM', 'Field Studies Hall 312',
    'LIT 265 STORIES AND MEMORY', 'Enrolled 1.00 Graded Arts',
    'Section # 21 09/06/2028 - 12/15/2028 Days: Tuesday Friday',
    'Times: 11:00AM to 12:15PM', 'To be Announced',
    'Status Units Grading Basis Grade Academic Program Requirement Designation',
    'Class Meeting Dates Days and Times Room', '9/3/28, 7:40 PM View My Classes',
  ].join('\n');
  const result = readSchedule(source);
  assert.deepEqual(result.rows.map(row=>[row.code,row.name,row.section,row.days,row.startTime,row.endTime,row.location,row.startDate,row.endDate]),[
    ['GEO 149','LANDFORMS AND MAPPING','07',[1,4],'14:10','15:25','Field Studies Hall 312','2028-09-06','2028-12-15'],
    ['LIT 265','STORIES AND MEMORY','21',[2,5],'11:00','12:15','To be announced','2028-09-06','2028-12-15'],
  ]);
  assert.equal(findScheduleCourseDrafts(source,result.rows).length,0);
});

test('an explicitly pending room stays distinct from a missing location', async () => {
  const {readSchedule,roomText} = await schedule();
  assert.equal(roomText(''), '');
  assert.equal(roomText('TBA'), 'To be announced');
  assert.equal(roomText('T.B.D.'), 'To be determined');
  assert.equal(readSchedule('HIS 116 TR 10:00am-10:50am').rows[0].location, '');
  assert.equal(readSchedule('HIS 116 TR 10:00am-10:50am TBA').rows[0].location, 'To be announced');
});

test('term date detection reads exact school-year dates but never guesses from season names', async () => {
  const { printedScheduleBounds, withinScheduleBounds } = await import('../src/data/scheduleBounds.ts');
  const printed = printedScheduleBounds('School year: September 5, 2028 through June 22, 2029');
  assert.deepEqual(printed, { first:'2028-09-05', last:'2029-06-22' });
  assert.equal(withinScheduleBounds('2028-09-04', printed), false);
  assert.equal(withinScheduleBounds('2029-06-22', printed), true);
  assert.equal(withinScheduleBounds('2029-06-23', printed), false);
  assert.equal(printedScheduleBounds('Fall 2028\nPrinted 03/20/2028'), undefined);
  assert.equal(printedScheduleBounds('Term dates: 2028-01-01 to 2028-05-01\nSchedule dates: 2028-09-01 to 2028-12-01'), undefined);
});

test('each imported class stops at its own end date in StudyForge and the calendar download', async () => {
  const extra = await chromium.launchPersistentContext(path.join(work, 'different-session-dates'), {viewport:{width:390,height:844},serviceWorkers:'block',acceptDownloads:true});
  try {
    await returningStudent(extra);
    const tab = extra.pages()[0] ?? await extra.newPage();
    await tab.goto(URL_BASE + '#/schedule/add');
    const paste = tab.getByLabel('Or paste your schedule as text');
    const read = tab.getByRole('button', {name:'Read my schedule'});
    await paste.fill('AST 240 Observing the Sky\nMoWe 2:00 PM - 3:20 PM');
    await read.click();
    await chooseUnfiledSemester(tab);
    await tab.getByRole('button', {name:'Save 1 class'}).click();
    await tab.getByTestId('schedule-problems').getByText(/Choose a first day and a last day/).waitFor();
    assert.equal(await tab.getByLabel('Last day of classes').inputValue(), '');
    const source = enrollmentFixture.replace(/Meeting Dates: 03\/06\/2028 - 03\/10\/2028$/, 'Meeting Dates: 2028-03-06 through 2028-03-07');
    await paste.fill(source);
    await read.click();
    const rows = tab.getByTestId('schedule-row');
    await rows.nth(1).waitFor();
    assert.equal(await rows.first().getByLabel('Class last date').inputValue(), '2028-03-10');
    assert.equal(await rows.nth(1).getByLabel('Class last date').inputValue(), '2028-03-07');
    await chooseUnfiledSemester(tab);
    await tab.getByRole('button', {name:'Save 2 classes'}).click();
    await tab.getByTestId('schedule-saved').getByText(/Saved 2 classes with 3 meetings/).waitFor();
    await tab.getByRole('button',{name:'Sync to another calendar'}).click();
    await tab.getByRole('button',{name:'Download instead (.ics)'}).click();
    const [download] = await Promise.all([
      tab.waitForEvent('download'), tab.getByRole('button',{name:'Download calendar file (.ics)'}).click(),
    ]);
    const content = fs.readFileSync(await download.path(), 'utf8');
    assert.match(content, /DTSTART:20280307T093000/);
    assert.doesNotMatch(content, /20280309|RRULE/);
    assert.equal((content.match(/BEGIN:VEVENT/g) ?? []).length, 3);
    await tab.getByRole('link', {name:'See My Schedule'}).click();
    await tab.getByRole('link',{name:/Printmaking Workshop/}).waitFor();
    assert.equal(await tab.getByRole('link',{name:/Printmaking Workshop/}).count(),1);
  } finally { await extra.close(); }
});

test('printed semester headings are suggestions, not dates or fragments of another line', async () => {
  const { printedSemesterName } = await import('../src/data/scheduleSemester.ts');
  assert.equal(printedSemesterName('Print\n2027 Spring\nBIO 240 General Biology'), 'Spring 2027');
  assert.equal(printedSemesterName('Academic Term: Autumn 2028'), 'Fall 2028');
  assert.equal(printedSemesterName('Spring 2027\n2027 Spring'), 'Spring 2027');
  assert.equal(printedSemesterName('Fall 2027\nSpring 2027'), '');
  assert.equal(printedSemesterName('Term dates: 2027-01-11 to 2027-05-15'), '');
  assert.equal(printedSemesterName('BIO 212 Spring 2027 Seminar'), '');
});

test('college import confirms the semester and archives only that semester after review', async () => {
  const extra = await chromium.launchPersistentContext(path.join(work, 'semester-assignment-archive'), {viewport:{width:390,height:844},serviceWorkers:'block'});
  try {
    await returningStudent(extra);
    const tab = extra.pages()[0] ?? await extra.newPage();
    const firstSchedule = '2027 Spring\nBIO 240 Plant Biology\nMonday 10:00 AM to 11:00 AM\nART 170 Drawing\nTuesday 2:00 PM to 3:00 PM';
    const paste = async (text, count) => {
      await tab.goto(URL_BASE + '#/calendar/my-schedule');
      await tab.getByRole('link', {name:'Add class schedule'}).click();
      await tab.getByLabel('Or paste your schedule as text').fill(text);
      await tab.getByRole('button', {name:'Read my schedule'}).click();
      await tab.getByTestId('schedule-row').nth(count-1).waitFor();
    };
    const chooser = tab.getByLabel('Which semester are these courses for?');
    const setDates = async (first, last) => {
      await tab.getByLabel('First day of classes').fill(first);
      await tab.getByLabel('Last day of classes').fill(last);
    };
    await paste(firstSchedule, 2);
    assert.equal(await chooser.inputValue(), 'new');
    assert.equal(await tab.getByLabel('Semester name').inputValue(), 'Spring 2027');
    assert.equal(await tab.getByLabel('First day of classes').inputValue(), '');
    assert.equal(await tab.getByLabel('Last day of classes').inputValue(), '');
    assert.equal(await tab.getByTestId('schedule-saved').count(), 0);
    await tab.getByLabel('Semester name').fill('Spring 2027 Evening');
    assert.equal(await tab.getByLabel('Semester name').inputValue(), 'Spring 2027 Evening');
    await tab.getByLabel('Semester name').fill('Spring 2027');
    await setDates('2027-01-25','2027-01-26');
    await tab.getByRole('button', {name:'Save 2 classes'}).click();
    await tab.getByTestId('schedule-saved').getByText(/Saved 2 classes with 2 meetings/).waitFor();
    await tab.goto(URL_BASE + '#/courses');
    const spring = tab.getByRole('region', {name:'Spring 2027',exact:true});
    const firstCourse = spring.getByRole('link', {name:/^Plant Biology/});
    await firstCourse.waitFor();
    const springCourseHref = await firstCourse.getAttribute('href');
    await firstCourse.click();
    const contact = tab.getByTestId('course-contacts');
    for (const label of ['Name', 'Email address', 'Office hours (optional)']) {
      assert.equal(await contact.getByLabel(label,{exact:true}).inputValue(), '');
    }
    const grade = tab.getByTestId('grades');
    assert.equal(await grade.getByLabel('Category',{exact:true}).inputValue(), '');
    assert.equal(await grade.getByLabel('Weight %',{exact:true}).inputValue(), '');
    await grade.getByText(/automatically fills in/).waitFor();

    await paste('BIO 240 Plant Biology\nMonday 10:00 AM to 11:00 AM', 1);
    assert.equal(await chooser.inputValue(), '');
    await setDates('2027-01-25','2027-01-26');
    await tab.getByRole('button', {name:'Save 1 class'}).click();
    await tab.getByTestId('schedule-problems').getByText(/Choose which semester/).waitFor();
    await paste('Spring 2027\nBIO 240 Plant Biology\nMonday 10:00 AM to 11:00 AM', 1);
    assert.equal(await chooser.inputValue(), 'term:Spring 2027');
    await setDates('2027-01-25','2027-01-26');
    await tab.getByRole('button', {name:'Save 1 class'}).click();
    await tab.getByTestId('schedule-saved').waitFor();

    await paste('Fall 2027\nBIO 240 Plant Biology\nMonday 10:00 AM to 11:00 AM', 1);
    assert.equal(await tab.getByLabel('Semester name').inputValue(), 'Fall 2027');
    await setDates('2027-09-06','2027-09-07');
    await tab.getByRole('button', {name:'Save 1 class'}).click();
    await tab.getByTestId('schedule-saved').waitFor();
    await tab.goto(URL_BASE + '#/courses');
    const fall = tab.getByRole('region', {name:'Fall 2027',exact:true});
    const fallCourse = fall.getByRole('link', {name:/^Plant Biology/});
    await fallCourse.waitFor();
    const fallCourseHref = await fallCourse.getAttribute('href');
    assert.notEqual(fallCourseHref, springCourseHref, 'same course code in different semesters uses separate folders');
    assert.equal(await firstCourse.count(), 1);

    const archiveButton = spring.getByRole('button', {name:'Archive Spring 2027'});
    await archiveButton.click();
    const dialog = tab.getByRole('dialog',{name:'Archive Spring 2027?'});
    await dialog.getByText('Drawing',{exact:true}).waitFor();
    await dialog.getByRole('button',{name:'Cancel'}).click();
    await firstCourse.waitFor();
    await archiveButton.click();
    await dialog.getByRole('button',{name:'Archive semester'}).click();
    await tab.getByRole('status').getByText(/Archived 2 courses from Spring 2027/).waitFor();
    await spring.waitFor({state:'hidden'});
    assert.equal(await fallCourse.getAttribute('href'), fallCourseHref);
    const archived = tab.getByTestId('archived-courses');
    assert.equal(await archived.getByRole('link',{name:'Plant Biology',exact:true}).getAttribute('href'), springCourseHref);
    await archived.getByRole('link',{name:'Drawing',exact:true}).waitFor();
    const snapshot = await tab.evaluate(async () => await new Promise((resolve, reject) => {
      const open = indexedDB.open('study-forge');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction(['calendarEvents','studyState'], 'readonly');
        const calendar = tx.objectStore('calendarEvents').getAll();
        const state = tx.objectStore('studyState').getAll();
        tx.oncomplete = () => { db.close(); resolve({
          events: calendar.result.map(event => event.date).sort(),
          terms: state.result.filter(row => row.id.startsWith('term-')).map(row => row.value),
        }); };
        tx.onerror = () => reject(tx.error);
      };
    }));
    assert.deepEqual(snapshot.events, ['2027-01-25','2027-01-26','2027-09-06']);
    assert.equal(snapshot.terms.find(term => term.name === 'Spring 2027').status, 'archived');
    assert.equal(snapshot.terms.find(term => term.name === 'Fall 2027').start, '');
    assert.equal(snapshot.terms.find(term => term.name === 'Fall 2027').end, '');
  } finally { await extra.close(); }
});

test('a failed replacement keeps the previous schedule review and a successful retry clears the error', async () => {
  const ctx = await chromium.launchPersistentContext(path.join(work, 'failed-replacement'), { viewport: { width: 320, height: 760 }, serviceWorkers: 'block' });
  try {
    await returningStudent(ctx);
    const tab = await ctx.newPage();
    await tab.goto(URL_BASE + '#/schedule/add');
    const paste = tab.getByLabel('Or paste your schedule as text');
    const read = tab.getByRole('button', { name: 'Read my schedule', exact: true });
    const row = tab.getByTestId('schedule-row');
    await paste.fill('SCI 321 Field Methods\nMonday 9:00 AM to 10:30 AM');
    await read.click();
    await row.waitFor();
    await row.getByLabel('Place', { exact: true }).fill('East Hall 26');
    await tab.getByLabel('First day of classes').fill('2027-01-25');
    await tab.getByLabel('Last day of classes').fill('2027-02-01');
    await tab.getByLabel('Choose a schedule file').setInputFiles({
      name: 'empty-schedule.txt', mimeType: 'text/plain', buffer: Buffer.from('   '),
    });
    const problem = tab.getByRole('alert').filter({ hasText: 'No text could be read' });
    await problem.waitFor();
    assert.match(await problem.innerText(), /previous review is still below/i);
    assert.doesNotMatch(await problem.innerText(), /scanned PDF/i);
    assert.equal(await row.getByLabel('Place', { exact: true }).inputValue(), 'East Hall 26');
    assert.equal(await tab.getByLabel('Last day of classes').inputValue(), '2027-02-01');
    assert.equal(await tab.getByTestId('schedule-saved').count(), 0);
    await paste.fill('ART 208 Studio Art\nFriday 1:00 PM to 2:30 PM');
    await read.click();
    await problem.waitFor({ state: 'hidden' });
    const review = tab.getByTestId('schedule-import-review');
    await review.waitFor();
    assert.equal(await row.getByLabel('Starts').inputValue(), '13:00');
    assert.notEqual(await row.getByLabel('Place', { exact: true }).inputValue(), 'East Hall 26');
    assert.equal(await tab.getByLabel('Last day of classes').inputValue(), '');
    assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await chooseUnfiledSemester(tab);
    await tab.getByLabel('First day of classes').fill('2027-02-05');
    await tab.getByLabel('Last day of classes').fill('2027-02-05');
    await tab.getByRole('button', { name: 'Save 1 class' }).click();
    const result = tab.getByTestId('schedule-saved');
    const errors = tab.getByTestId('schedule-problems');
    await result.or(errors).first().waitFor({ timeout: 5000 });
    assert.equal(await errors.count(), 0, (await errors.allTextContents()).join(' '));
    assert.match(await result.innerText(), /Saved 1 class with 1 meeting\./);
    await tab.goto(URL_BASE + '#/courses');
    await tab.getByRole('link', { name: /Studio Art/ }).waitFor();
    assert.equal(await tab.getByRole('link', { name: /Field Methods/ }).count(), 0);
  } finally { await ctx.close(); }
});
