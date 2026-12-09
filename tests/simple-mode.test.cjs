const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const port = Number(process.env.SIMPLE_MODE_PORT || 4608);
const base = `http://localhost:${port}/`;
let server, browser;

before(async () => {
  const dist = process.env.SIMPLE_MODE_DIST;
  server = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort', ...(dist ? ['--outDir', dist] : [])], { stdio: 'ignore', detached: true });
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

async function student(t, mobile = false) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 320, height: 700 } : { width: 1100, height: 680 },
    hasTouch: mobile, isMobile: mobile, serviceWorkers: 'block',
  });
  t.after(() => context.close());
  await returningStudent(context);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', problem => errors.push(problem.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.goto(base + '#/courses');
  await page.getByRole('heading', { name: 'Courses', exact: true }).waitFor();
  await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('study-forge');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const now = Date.now();
      const date = new Date();
      const today = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
      const tx = db.transaction(['courses', 'plannerItems', 'materials'], 'readwrite');
      tx.onerror = () => reject(tx.error);
      tx.oncomplete = () => { db.close(); resolve(); };
      for (const [id, name, position] of [['science', 'Science', 0], ['history', 'History', 1]]) {
        tx.objectStore('courses').put({ id, name, color: '#176b72', code: '', term: '', position, status: 'active', statusAt: now, createdAt: now, updatedAt: now });
      }
      for (const [id, title, courseId, estimateHours, dueTime, materialIds] of [
        ['outline', 'Write lab outline', 'science', 1.5, '12:00', ['reading']],
        ['map', 'Label map', 'history', null, '18:00', []],
      ]) {
        tx.objectStore('plannerItems').put({ id, title, courseId, estimateHours, materialIds, type: 'Assignment', dueDate: today, dueTime, status: 'Not Started', priority: 'Normal', points: null, earnedPoints: null, categoryId: null, details: '', createdAt: now, updatedAt: now });
      }
      tx.objectStore('materials').put({ id: 'reading', name: 'Lab instructions', mimeType: '', size: 0, hash: '', courseId: 'science', topicId: null, kind: 'link', url: 'https://example.test/reading', category: 'other', status: 'active', statusAt: now, createdAt: now, updatedAt: now });
    };
  }));
  await page.goto(base + '#/');
  const start = page.getByRole('link', { name: /^Start studying:/ });
  await start.waitFor();
  return { page, start };
}

test('desktop Simple Mode keeps the same next action, keyboard access to More, and the chosen mode after reload', async (t) => {
  const { page, start } = await student(t);
  const mainNav = page.getByRole('navigation', { name: 'Main', exact: true });
  const fullStats = page.getByRole('group', { name: 'Activity and workload totals' });
  const firstAction = await start.getAttribute('href');
  await fullStats.waitFor();
  assert.equal(await mainNav.getByRole('link', { name: 'Notes', exact: true }).count(), 1);

  await page.getByRole('button', { name: 'Try Simple Mode' }).click();
  await fullStats.waitFor({ state: 'hidden' });
  const compact = page.getByRole('region', { name: 'Workload and sources' });
  await compact.getByText('1h 30m estimated for the next 7 days; 1 without an estimate.').waitFor();
  assert.equal(await compact.getByRole('link', { name: 'Open linked source' }).getAttribute('href'), '#/files/reading');
  assert.equal(await start.getAttribute('href'), firstAction);
  await page.getByTestId('backup-reminder').waitFor();
  await page.reload();
  await compact.waitFor();
  assert.equal(await mainNav.getByRole('link', { name: 'Notes', exact: true }).count(), 0);

  const more = mainNav.getByRole('button', { name: 'More', exact: true });
  await more.focus();
  await page.keyboard.press('Enter');
  const panel = page.getByTestId('nav-more-sheet');
  await panel.getByRole('link', { name: 'Notes', exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'detached' });
  assert.equal(await more.evaluate((el) => el === document.activeElement), true);
  await more.click();
  await panel.getByRole('link', { name: 'Notes', exact: true }).click();
  await page.getByRole('heading', { name: 'Notes', exact: true }).waitFor();
  await more.click();
  await panel.getByRole('button', { name: 'Switch to Full view' }).click();
  await panel.waitFor({ state: 'detached' });
  assert.equal(await mainNav.getByRole('link', { name: 'Notes', exact: true }).count(), 1);
  await mainNav.getByRole('link', { name: 'Today', exact: true }).click();
  await fullStats.waitFor();
  assert.equal(await start.getAttribute('href'), firstAction);
});

test('phone Simple Mode uses each school level’s wording without closing off Full view or any phone tools', async (t) => {
  const { page } = await student(t, true);
  await page.goto(base + '#/settings/appearance');
  await page.getByRole('radio', { name: 'Full view', exact: true }).waitFor();
  await page.locator('label.segment').filter({ hasText: /^Simple Mode$/ }).click();
  await page.locator('label.segment').filter({ hasText: /^Larger$/ }).click();
  assert.equal(await page.getByRole('radio', { name: 'Simple Mode', exact: true }).isChecked(), true);

  for (const [level, title] of [['elementary', 'My school day'], ['middle', 'My checklist'], ['high', 'What’s due across classes'], ['college', 'Workload and sources']]) {
    await page.goto(base + '#/settings/school');
    await page.getByTestId('school-level').selectOption(level);
    await page.goto(base + '#/');
    const compact = page.getByRole('region', { name: title });
    await compact.waitFor();
    assert.equal(await compact.getByRole('link', { name: level === 'elementary' ? 'Practice at my pace' : 'Untimed practice' }).getAttribute('href'), '#/practice');
    if (level === 'middle') await compact.getByRole('button', { name: 'Mark Label map done' }).waitFor();
    if (level === 'high') {
      await compact.getByText('Science', { exact: true }).waitFor();
      await compact.getByText('History', { exact: true }).waitFor();
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
  }
  const more = page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('button', { name: 'More', exact: true });
  await more.click();
  const panel = page.getByTestId('nav-more-sheet');
  await panel.getByRole('link', { name: 'Trash' }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
  await panel.getByRole('link', { name: 'Trash' }).click();
  await page.getByRole('heading', { name: 'Trash', exact: true }).waitFor();
  await page.goto(base + '#/settings/school');
  await page.getByTestId('school-level').selectOption('middle');
  await page.goto(base + '#/');
  const checklist = page.getByRole('region', { name: 'My checklist' });
  await checklist.getByRole('button', { name: 'Mark Label map done' }).click();
  await checklist.getByRole('link', { name: 'Label map', exact: true }).waitFor({ state: 'hidden' });
  await checklist.getByRole('link', { name: 'Write lab outline', exact: true }).waitFor();
  await page.reload();
  await checklist.getByRole('link', { name: 'Write lab outline', exact: true }).waitFor();
  assert.equal(await checklist.getByRole('link', { name: 'Label map', exact: true }).count(), 0);
  await page.goto(base + '#/');
  await page.getByRole('button', { name: 'Switch to Full view' }).click();
  await page.getByRole('group', { name: 'Activity and workload totals' }).waitFor();
});

test('the walkthrough can still highlight its Full view targets while Simple Mode is selected', async (t) => {
  const { page } = await student(t);
  await page.getByRole('button', { name: 'Try Simple Mode' }).click();
  await page.getByRole('button', { name: 'Help', exact: true }).click();
  await page.getByRole('menuitem', { name: /Take the walkthrough/ }).click();
  await page.locator('body.tour-active').waitFor();
  await page.locator('.nav-links > .nav-extra[href="#/notes"]').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'Close walkthrough' }).click();
  await page.locator('body.tour-active').waitFor({ state: 'detached' });
  await page.locator('.nav-links > .nav-extra[href="#/notes"]').waitFor({ state: 'hidden' });
  await page.getByRole('region', { name: 'Workload and sources' }).waitFor();
});


test('Today puts the optional view switch below the primary action with room to tap', async (t) => {
  const { page, start } = await student(t, true);
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    const candidate = page.getByRole('button', { name: 'Try Simple Mode' });
    const [primary, secondary] = await Promise.all([start.boundingBox(), candidate.boundingBox()]);
    assert.ok(secondary.height >= 44, `view switch has a full tap target at ${width}px`);
    assert.ok(secondary.y - (primary.y + primary.height) >= 12, `separate action rows at ${width}px`);
    assert.ok(secondary.x >= 0 && secondary.x + secondary.width <= width + 1);
  }
});
