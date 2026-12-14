const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');
const port = 4761;
const root = 'http://localhost:' + port + '/';
let browser, preview, plan, leave;
before(async () => {
  plan = await import(path.join(__dirname, '../src/data/studyPlanRules.ts'));
  leave = await import(path.join(__dirname, '../src/data/leaveRules.ts'));
  preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore', detached: true });
  for (let i = 0; i < 90; i++) { try { if ((await fetch(root)).ok) break; } catch {} await new Promise((resolve) => setTimeout(resolve, 100)); }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); try { process.kill(-preview.pid); } catch {} });

const work = (id, dueDate, estimateHours, extra = {}) => ({ id, title: id, type: 'Assignment', dueDate, dueTime: '', status: 'Not Started', priority: 'Normal', estimateHours, courseId: null, ...extra });
const mins = (time) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
// Monday, December 14, 2026.
const now = { date: '2026-12-14', time: '07:00' };
const make = (level, items, busy = [], more = {}) => plan.buildStudyPlan({ items, busy, reserved: [], times: plan.STUDY_TIMES[level], level, now, ...more });

test('sessions stay clear of classes, the walk there and back, rest, lunch and dinner', () => {
  const classes = [{ date: '2026-12-14', startTime: '10:00', endTime: '11:15', travel: 15, rest: true }, { date: '2026-12-14', startTime: '13:00', endTime: '14:15', travel: 15, rest: true }];
  const { sessions, meals } = make('college', [work('paper', '2026-12-16', 6)], classes);
  const monday = sessions.filter((entry) => entry.date === '2026-12-14');
  assert.ok(monday.length > 0);
  for (const entry of monday) {
    const [a, b] = [mins(entry.startTime), mins(entry.endTime)];
    for (const [from, to] of [[9 * 60 + 45, 12 * 60], [12 * 60 + 45, 15 * 60]]) assert.ok(b <= from || a >= to, entry.startTime);
    for (const meal of meals.filter((item) => item.date === entry.date)) assert.ok(b <= mins(meal.startTime) || a >= mins(meal.endTime));
  }
  // Lunch found its own gap between the two classes.
  const lunch = meals.find((item) => item.date === '2026-12-14' && item.name === 'Lunch');
  assert.ok(mins(lunch.startTime) >= 11 * 60 + 30 && mins(lunch.endTime) <= 12 * 60 + 45 || mins(lunch.startTime) >= 14 * 60 + 30);
});

test('every day keeps free time, Friday evening and Saturday stay clear, and Sunday is lighter', () => {
  const { sessions } = make('college', Array.from({ length: 9 }, (_, index) => work(`job ${index}`, '2026-12-27', 8)));
  const totals = {};
  for (const entry of sessions) {
    totals[entry.date] = (totals[entry.date] ?? 0) + entry.minutes;
    assert.ok(mins(entry.endTime) <= 19 * 60, 'the two hours before 9 PM are free');
    if (entry.date === '2026-12-18') assert.ok(mins(entry.endTime) <= 17 * 60);
  }
  assert.equal(totals['2026-12-19'], undefined);
  assert.ok(totals['2026-12-20'] > 0 && totals['2026-12-20'] <= 90);
  assert.ok(totals['2026-12-16'] > 90 && totals['2026-12-16'] <= 180);
});

test('each school level gets its own hours, session length and amount', () => {
  const schoolDays = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];
  for (const level of ['high', 'middle', 'elementary']) {
    const times = plan.STUDY_TIMES[level];
    const { sessions } = make(level, [work('reading', '2026-12-18', 3)], [], { schoolDays });
    assert.ok(sessions.length > 0, level);
    for (const entry of sessions) {
      assert.ok(mins(entry.startTime) >= mins(times.schoolTo) + times.rest, `${level} ${entry.startTime}`);
      assert.ok(entry.minutes <= times.session + 15);
    }
    for (const date of schoolDays) assert.ok(sessions.filter((entry) => entry.date === date).reduce((sum, entry) => sum + entry.minutes, 0) <= times.most);
  }
  assert.ok(plan.usualMinutes('Assignment', 'elementary') < plan.usualMinutes('Assignment', 'middle'));
  assert.ok(plan.usualMinutes('Assignment', 'middle') < plan.usualMinutes('Assignment', 'college'));
});

test('work is finished before its due date, or the plan says what does not fit', () => {
  const result = make('college', [work('short', '2026-12-17', 2), work('impossible', '2026-12-15', 20), work('handed in', '2026-12-16', 3, { status: 'Submitted' })]);
  const short = result.sessions.filter((entry) => entry.itemId === 'short');
  assert.ok(short.every((entry) => entry.date < '2026-12-17'));
  assert.ok(new Set(short.map((entry) => entry.date)).size > 1 || short.length === 1);
  assert.deepEqual(result.short.map((entry) => entry.item.id).includes('impossible'), true);
  assert.equal(result.sessions.some((entry) => entry.itemId === 'handed in'), false);
  const skipped = make('college', [work('short', '2026-12-17', 2)], [], { skipped: ['short|2026-12-14'] });
  assert.equal(skipped.sessions.some((entry) => entry.date === '2026-12-14'), false);
});

test('saved study times that make no sense fall back to that level’s usual ones', () => {
  assert.deepEqual(plan.cleanStudyTimes(null, 'middle'), plan.STUDY_TIMES.middle);
  const odd = plan.cleanStudyTimes({ from: '22:00', to: '09:00', session: 7, days: [1, 99], leisure: 'lots' }, 'college');
  assert.equal(odd.from, '09:00');
  assert.equal(odd.session, 45);
  assert.deepEqual(odd.days, [1]);
  assert.equal(odd.leisure, 120);
});

test('a place becomes a building, and online classes have no walk', () => {
  assert.equal(plan.buildingOf('Science Hall 204'), 'Science Hall');
  assert.equal(plan.buildingOf('Biology Building, Room 101A'), 'Biology Building');
  assert.equal(plan.buildingOf('Room 12'), '');
  assert.equal(plan.buildingOf('Online'), '');
  assert.equal(plan.buildingOf('To be announced'), '');
  assert.equal(plan.travelMinutes({ kind: 'Class', location: 'To be announced' }, 'college'), 15);
  assert.equal(plan.travelMinutes({ kind: 'Class', location: 'Zoom' }, 'college'), 0);
  assert.equal(plan.travelMinutes({ kind: 'Class', location: 'Science Hall 204' }, 'college'), 15);
  assert.match(plan.directionsTo('Science Hall 204', 'State College'), /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=Science\+Hall%2C\+State\+College&travelmode=walking$/);
});

test('the time to leave counts the trip and packing up, and waits for the class before to end', () => {
  const outing = (title, startTime, endTime) => ({ key: title, title, startTime, endTime, location: '', online: false, travel: 15 });
  const day = [outing('Biology', '14:00', '15:15')];
  assert.equal(leave.timeToLeave(day, '13:34', 5), null);
  assert.equal(leave.timeToLeave(day, '13:35', 5).leaveBy, '13:45');
  assert.equal(leave.timeToLeave(day, '14:00', 5), null);
  const close = [outing('Math', '12:30', '13:50'), ...day];
  assert.equal(leave.timeToLeave(close, '13:40', 5), null);
  assert.equal(leave.timeToLeave(close, '13:50', 5).outing.title, 'Biology');
});

async function student(t, time, width = 1280) {
  const context = await browser.newContext({ viewport: { width, height: 850 }, timezoneId: 'America/New_York', serviceWorkers: 'block' });
  t.after(() => context.close());
  await returningStudent(context);
  const page = await context.newPage();
  await page.clock.install({ time: new Date(time) });
  await page.goto(root + '#/');
  await page.getByRole('heading', { name: /Start with one/ }).waitFor();
  await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('study-forge');
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction(['plannerItems', 'calendarEvents'], 'readwrite');
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => { db.close(); resolve(); };
      const clock = { createdAt: 1, updatedAt: 1 };
      tx.objectStore('plannerItems').add({ id: 'essay', title: 'History essay', dueDate: '2026-12-17', dueTime: '', courseId: null, type: 'Assignment', priority: 'Normal', status: 'Not Started', estimateHours: 2, points: null, earnedPoints: null, categoryId: null, details: '', ...clock });
      tx.objectStore('calendarEvents').add({ id: 'bio', title: 'Biology', kind: 'Class', startTime: '14:00', endTime: '15:15', location: 'Science Hall 204', date: '2026-12-14', courseId: 'bio-course', whatToDo: '', priority: 'Normal', completed: false, seriesId: '', plannerItemId: null, source: 'manual', sourceCalendar: '', hidden: false, ...clock });
    };
  }));
  await page.reload();
  return page;
}

test('Calendar has a Study plan of its own that makes itself, and adding it can be undone', async (t) => {
  const page = await student(t, '2026-12-14T13:00:00Z');
  await page.goto(root + '#/calendar');
  await page.getByRole('heading', { name: 'Study Forge Calendar' }).waitFor();
  assert.equal(await page.getByText('Print a study plan').count(), 0);
  await page.getByTestId('calendar-study-plan').click();
  await page.getByRole('heading', { name: 'Study plan', exact: true }).waitFor();
  const sheet = page.getByRole('region', { name: 'Your study plan, day by day' });
  await sheet.getByRole('link', { name: 'History essay' }).first().waitFor();
  await sheet.getByRole('link', { name: 'Biology', exact: true }).waitFor();
  // Walking, meals and rest are counted but never listed.
  assert.equal(await sheet.getByText(/lunch|dinner|walk|break/i).count(), 0);
  await page.getByRole('button', { name: 'Add this plan to my calendar' }).click();
  await page.getByRole('status').filter({ hasText: /Added \d+ study block/ }).waitFor();
  // Once it's on the calendar, the same time isn't suggested twice.
  await page.getByTestId('study-plan-summary').getByText('No study sessions to suggest for these days').waitFor();
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Add this plan to my calendar' }).waitFor();
});

test('New to campus? is its own college page, goes by the college entered, and is never in Study plan', async (t) => {
  const page = await student(t, '2026-12-14T13:00:00Z', 390);
  await page.goto(root + '#/calendar/study-plan');
  await page.getByRole('region', { name: 'Your study plan, day by day' }).getByRole('link', { name: 'Biology', exact: true }).waitFor();
  assert.equal(await page.getByText('New to campus?').count(), 0);
  await page.goto(root + '#/calendar');
  await page.getByRole('link', { name: 'New to campus?' }).click();
  await page.getByRole('heading', { name: 'New to campus?', level: 1 }).waitFor();
  await page.getByLabel('Show directions to my').check();
  await page.getByText(/so directions go to the right campus/).waitFor();
  assert.equal(await page.locator('.directions-link').count(), 0, 'no link before the college is known');
  const link = page.getByRole('link', { name: 'Directions to Biology, opens Google Maps' });
  for (const [typed, sent] of [['State College', 'State+College'], ['Lakeside University', 'Lakeside+University']]) {
    await page.getByLabel(/^Name of your/).fill(typed);
    await link.waitFor();
    assert.ok((await link.getAttribute('href')).includes('destination=Science+Hall%2C+' + sent));
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.goto(root + '#/calendar/study-plan');
  await page.getByRole('region', { name: 'Your study plan, day by day' }).getByRole('link', { name: 'Biology', exact: true }).waitFor();
  assert.equal(await page.locator('.directions-link').count(), 0);
  // Grades 1 to 12 have rooms inside one building, so the page isn't there for them at all.
  for (const level of ['high', 'middle', 'elementary']) {
    await page.goto(root + '#/settings/school');
    await page.getByTestId('school-level').selectOption(level);
    await page.goto(root + '#/calendar');
    await page.getByRole('navigation', { name: 'Calendar tools' }).waitFor();
    assert.equal(await page.getByText('New to campus?').count(), 0, level);
    await page.goto(root + '#/calendar/campus');
    await page.waitForURL(/#\/calendar$/);
    assert.equal(await page.locator('.directions-link').count(), 0, level);
  }
});

test('the time to leave shows on any page, and Got it puts it away', async (t) => {
  const page = await student(t, '2026-12-14T18:38:00Z');
  const reminder = page.getByTestId('leave-reminder');
  await reminder.getByText('Biology starts in 22 minutes').waitFor();
  await reminder.getByText(/takes about 15 minutes to get there\. Pack up and leave by 1:45/).waitFor();
  await page.goto(root + '#/notes');
  await reminder.waitFor();
  await reminder.getByRole('button', { name: 'Got it' }).click();
  await reminder.waitFor({ state: 'detached' });
  await page.reload();
  await page.getByRole('heading', { name: 'Notes', exact: true }).first().waitFor();
  assert.equal(await reminder.count(), 0);
});
