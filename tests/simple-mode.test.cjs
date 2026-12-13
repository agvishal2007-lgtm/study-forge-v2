const { mainTab, tools, openTool } = require('./workspace-navigation.cjs');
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
  const start = page.getByRole('link', { name: /^(Start studying|Work on|Study for):/ });
  await start.waitFor();
  return { page, start };
}

async function setSimple(page, on) {
  const settings = await page.context().newPage();
  try {
    await settings.goto(base + '#/settings/appearance');
    const toggle = settings.getByRole('switch', { name: 'Simple Mode', exact: true });
    await toggle.waitFor();
    if ((await toggle.isChecked()) !== on) await toggle.press('Space');
    assert.equal(await toggle.isChecked(), on);
    await page.waitForFunction(expected => Boolean(document.querySelector('.shell')?.dataset.simpleMode) === expected, on);
  } finally {
    await settings.close();
  }
}

test('desktop Simple Mode keeps the same next action, keyboard workspace access, and the chosen mode after reload', async (t) => {
  const { page, start } = await student(t);
  const fullStats = page.getByRole('group', { name: 'Activity and workload totals' });
  const firstAction = await start.getAttribute('href');
  await fullStats.waitFor();
  const detailed = page.getByRole('region', { name: 'Daily homepage' });
  const quickActions = page.getByRole('navigation', { name: 'Quick actions' });
  await detailed.waitFor();
  await quickActions.waitFor();

  await setSimple(page, true);
  await fullStats.waitFor({ state: 'hidden' });
  await detailed.waitFor({ state: 'hidden' });
  await quickActions.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => Boolean(document.querySelector('.shell')?.dataset.simpleMode));
  const compact = page.getByRole('region', { name: 'Workload and sources' });
  await compact.getByText('1h 30m estimated for the next 7 days; 1 without an estimate.').waitFor();
  assert.equal(await compact.getByRole('link', { name: 'Open linked source' }).getAttribute('href'), '#/files/reading');
  assert.equal(await start.getAttribute('href'), firstAction);
  await page.getByTestId('backup-reminder').waitFor();
  // The top bar button shows the mode; the page itself never repeats it.
  assert.equal(await page.getByText('Simple Mode is on').count(), 0);
  await page.reload();
  await compact.waitFor();

  await mainTab(page, 'Learn & Capture').press('Enter');
  await tools(page, 'Learn & Capture').getByRole('link', { name: 'Notes', exact: true }).press('Enter');
  await page.getByRole('heading', { name: 'Notes', exact: true }).waitFor();
  await mainTab(page, 'Manage').click();
  await setSimple(page, false);
  await openTool(page, 'Today');
  await fullStats.waitFor();
  assert.equal(await start.getAttribute('href'), firstAction);
});

test('Appearance explains what Simple Mode changes and opens the result on desktop and phone', async (t) => {
  for (const mobile of [false, true]) {
    const { page } = await student(t, mobile);
    await page.goto(base + '#/settings/appearance');
    const toggle = page.getByRole('switch', { name: 'Simple Mode', exact: true });
    await toggle.waitFor();
    assert.equal(await toggle.isChecked(), false);
    await toggle.press('Space');
    assert.equal(await toggle.isChecked(), true);
    await page.getByText(/Turning this off restores the full layout/).waitFor();
    await page.reload();
    await toggle.waitFor();
    assert.equal(await toggle.isChecked(), true);
    await page.goto(base + '#/');
    await page.waitForFunction(() => Boolean(document.querySelector('.shell')?.dataset.simpleMode));
    const links = page.getByRole('navigation', { name: 'Main', exact: true }).getByTestId('workspace-primary').getByRole('link');
    assert.equal(await links.count(), 4);
    await page.reload();
    await page.waitForFunction(() => Boolean(document.querySelector('.shell')?.dataset.simpleMode));
  }
});

test('phone Simple Mode uses each school level’s wording without closing off Full view or any phone tools', async (t) => {
  const { page } = await student(t, true);
  await page.goto(base + '#/settings/appearance');
  const toggle = page.getByRole('switch', { name: 'Simple Mode', exact: true });
  await toggle.waitFor();
  await toggle.press('Space');
  await page.locator('label.segment').filter({ hasText: /^Larger$/ }).click();
  assert.equal(await toggle.isChecked(), true);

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
  await mainTab(page, 'Manage').click();
  const trash = tools(page, 'Manage').getByRole('link', { name: 'Trash', exact: true });
  await trash.waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
  await trash.click();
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
  await setSimple(page, false);
  await page.getByRole('group', { name: 'Activity and workload totals' }).waitFor();
});

test('the walkthrough can still highlight its Full view targets while Simple Mode is selected', async (t) => {
  const { page } = await student(t);
  await setSimple(page, true);
  await page.getByRole('button', { name: 'Help', exact: true }).click();
  await page.getByRole('menuitem', { name: /Take the walkthrough/ }).click();
  await page.locator('body.tour-active').waitFor();
  await mainTab(page, 'Learn & Capture').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'Close walkthrough' }).click();
  await page.locator('body.tour-active').waitFor({ state: 'detached' });
  await mainTab(page, 'Learn & Capture').waitFor({ state: 'visible' });
  await page.getByRole('region', { name: 'Workload and sources' }).waitFor();
});


test('Appearance provides one accessible switch with room to tap and no duplicate controls', async (t) => {
  const { page } = await student(t, true);
  await page.goto(base + '#/settings/appearance');
  const toggle = page.getByRole('switch', { name: 'Simple Mode', exact: true });
  await toggle.waitFor();
  assert.equal(await toggle.count(), 1);
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    const box = await toggle.boundingBox();
    assert.ok(box.height >= 44 && box.width >= 44, `switch has a full tap target at ${width}px`);
    assert.ok(box.x >= 0 && box.x + box.width <= width + 1);
  }
  for (const path of ['/', '/learn', '/review', '/manage']) {
    await page.goto(base + '#' + path);
    await page.locator('main h1').first().waitFor();
    assert.equal(await toggle.count(), 0);
    assert.equal(await page.getByRole('button', { name: /Try Simple Mode|Switch to Full view/ }).count(), 0);
  }
});

test('an empty phone dashboard visibly changes without losing a course draft', async (t) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  t.after(() => context.close());
  await returningStudent(context);
  const page = await context.newPage();
  await page.goto(base + '#/');
  const form = page.getByLabel('Course name');
  await form.fill('Unsaved example');
  await setSimple(page, true);
  await page.getByRole('heading', { name: 'Choose one thing to start' }).waitFor();
  await page.waitForFunction(() => Boolean(document.querySelector('.shell')?.dataset.simpleMode));
  await form.waitFor({ state: 'hidden' });
  const showForm = page.getByRole('button', { name: 'Add your first course', exact: true });
  await showForm.click();
  assert.equal(await form.inputValue(), 'Unsaved example');
  await page.getByRole('button', { name: 'Close form', exact: true }).click();
  await form.waitFor({ state: 'hidden' });
  await setSimple(page, false);
  await form.waitFor();
  assert.equal(await form.inputValue(), 'Unsaved example');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
});

test('Simple Mode gives Learn & Capture, Review and Manage three starting tools without hiding the rest', async (t) => {
  for (const mobile of [false, true]) {
    const { page } = await student(t, mobile);
    await setSimple(page, true);
    for (const [tab, key, primary, extra, disclosure] of [
      ['Learn & Capture', 'learn', 'Go to Notes', 'Open Guided Learn', 'More learning tools'],
      ['Review', 'review', 'Open Flashcards', 'View progress', 'More review tools'],
      ['Manage', 'manage', 'Open Settings', 'Open Trash', 'More settings and tools'],
    ]) {
      await mainTab(page, tab).click();
      const home = page.getByTestId('workspace-home-' + key);
      await home.waitFor();
      await page.waitForFunction(() => Boolean(document.querySelector('.shell')?.dataset.simpleMode));
      assert.equal(await home.locator(':scope > .workspace-home-grid > li').count(), 3);
      await home.getByRole('link', { name: primary, exact: true }).waitFor();
      const more = home.locator('summary', { hasText: disclosure });
      const other = home.getByRole('link', { name: extra, exact: true });
      await other.waitFor({ state: 'hidden' });
      await more.press('Enter');
      await other.waitFor();
      await more.press('Space');
      await other.waitFor({ state: 'hidden' });
      await page.reload();
      await home.waitFor();
      await page.waitForFunction(() => Boolean(document.querySelector('.shell')?.dataset.simpleMode));
      await other.waitFor({ state: 'hidden' });
      assert.ok(await home.evaluate(node => document.documentElement.scrollWidth <= innerWidth + 1));
    }
    const home = page.getByTestId('workspace-home-manage');
    await setSimple(page, false);
    await home.getByRole('link', { name: 'Open Trash', exact: true }).waitFor();
    assert.equal(await home.locator('summary').count(), 0);
  }
});

test('a narrow Simple Mode course keeps learning actions visible and puts archive and Trash behind one disclosure', async (t) => {
  const { page } = await student(t, true);
  await setSimple(page, true);
  await page.goto(base + '#/courses/science');
  await page.getByRole('heading', { name: 'Science', exact: true }).waitFor();
  // Archive and Trash now sit at the bottom of the course page.
  const head = page.locator('.course-lifecycle');
  const options = head.getByText('More course options', { exact: true });
  const trash = head.getByRole('button', { name: 'Move to Trash', exact: true });
  await options.waitFor();
  assert.equal(await trash.isVisible(), false);
  for (const name of ['Record a lecture', 'Add assignment']) {
    assert.equal(await page.getByRole('link', { name, exact: true }).isVisible(), true);
  }
  assert.equal(await page.getByRole('heading', { name: 'Instructor contacts' }).isVisible(), true);
  await options.press('Enter');
  await trash.waitFor();
  await options.press('Enter');
  assert.equal(await trash.isVisible(), false);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await setSimple(page, false);
  await trash.waitFor();
  assert.equal(await options.count(), 0);
});

test('the top bar Simple Mode button flips the one setting and fits a 320px phone', async (t) => {
  for (const [mobile, width] of [[true, 320], [true, 390], [false, 1280]]) {
    const { page } = await student(t, mobile);
    await page.setViewportSize({ width, height: 800 });
    const button = page.locator('nav.topbar').getByRole('button', { name: 'Simple Mode', exact: true });
    await button.waitFor();
    assert.equal(await button.getAttribute('aria-pressed'), 'false');
    // Every control in the bar stays on screen with a full tap target.
    const boxes = await page.locator('nav.topbar > *:visible').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect()).filter(box => box.width > 0).map(box => ({ left: box.left, right: box.right, height: box.height })));
    for (const box of boxes) assert.ok(box.left >= 0 && box.right <= width + 1, `top bar control on screen at ${width}px`);
    const own = await button.boundingBox();
    assert.ok(own.width >= 40 && own.height >= 40, `Simple Mode button is tappable at ${width}px`);

    await button.click();
    await page.waitForFunction(() => Boolean(document.querySelector('.shell')?.dataset.simpleMode));
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    await page.waitForFunction(() => Boolean(document.querySelector('.shell')?.dataset.simpleMode));
    await page.goto(base + '#/settings/appearance');
    const toggle = page.getByRole('switch', { name: 'Simple Mode', exact: true });
    await toggle.waitFor();
    assert.equal(await toggle.isChecked(), true, 'Settings shows the same switch turned on');
    await button.click();
    assert.equal(await toggle.isChecked(), false, 'and turning it off from the bar turns Settings off too');
    await page.reload();
    await toggle.waitFor();
    assert.equal(await toggle.isChecked(), false);
  }
});

test('⋯ More holds the to-do list, sounds and light/dark on every phone', async (t) => {
  const { page } = await student(t, true);
  // Every phone width, from the smallest to the largest phones, keeps the three tools in ⋯ More.
  for (const width of [320, 390, 393, 440, 600]) {
    await page.setViewportSize({ width, height: 800 });
    const more = page.getByTestId('topbar-more');
    await more.waitFor();
    for (const id of ['todo-toggle', 'sound-toggle', 'theme-toggle']) assert.equal(await page.getByTestId(id).isVisible(), false, `${id} is in ⋯ More at ${width}px`);
    for (const name of ['Add', 'Search', 'Simple Mode', 'Log In / Sign Up']) await page.locator('nav.topbar').getByRole(name === 'Search' || name === 'Log In / Sign Up' ? 'link' : 'button', { name, exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
  }
  const more = page.getByTestId('topbar-more');
  await more.click();
  const menu = page.getByTestId('topbar-more-menu');
  await menu.waitFor();
  const box = await menu.boundingBox();
  // The loop ends at 600px wide; the menu must fit inside that screen.
  assert.ok(box.x >= 0 && box.x + box.width <= page.viewportSize().width + 1, 'the menu stays on screen');
  // To-do list.
  await page.getByTestId('more-todo').click();
  await page.getByTestId('todo-panel').waitFor();
  await menu.waitFor({ state: 'hidden' });
  // Light and dark.
  const darkBefore = await page.evaluate(() => document.documentElement.dataset.theme ?? document.documentElement.className);
  await more.click();
  await page.getByTestId('more-theme').click();
  assert.notEqual(await page.evaluate(() => document.documentElement.dataset.theme ?? document.documentElement.className), darkBefore);
  // Focus sounds open inside the menu, with every sound and the volume.
  await more.click();
  await page.getByTestId('more-sounds').click();
  await page.getByTestId('sound-pick-brown').waitFor();
  await page.getByTestId('sound-volume').waitFor();
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  // A tablet and a computer have room, so the three tools are on the bar and there is no ⋯ More.
  for (const width of [768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const id of ['todo-toggle', 'sound-toggle', 'theme-toggle']) await page.getByTestId(id).waitFor();
    assert.equal(await more.isVisible(), false, `no ⋯ More at ${width}px`);
  }
});
