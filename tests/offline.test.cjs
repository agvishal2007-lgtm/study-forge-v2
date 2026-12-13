const { mainTab, tools, openTool, revealCourseForm } = require('./workspace-navigation.cjs');
// Turns the network off in a real browser and checks that Study Forge keeps working.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const URL_BASE = 'http://localhost:4185/';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-offline-'));
const shots = path.join(__dirname, '..', 'test-output');
fs.mkdirSync(shots, { recursive: true });
// A private copy of the site, because one test publishes a pretend new version.
const site = path.join(work, 'site');
fs.cpSync(path.join(__dirname, '..', 'dist'), site, { recursive: true });
let server;
let context;
let page;
const pageErrors = [];
// On a phone, sections that aren't on the bottom bar are under More.
const nav = (name) => openTool(page, name);

const PDF = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj
xref
0 4
0000000000 65535 f 
0000000009 00000 n 
0000000052 00000 n 
0000000101 00000 n 
trailer<</Size 4/Root 1 0 R>>
startxref
165
%%EOF`;

before(async () => {
  server = spawn('npx', ['vite', 'preview', '--port', '4185', '--strictPort', '--outDir', site], { cwd: path.join(__dirname, '..'), stdio: 'ignore', detached: true });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(URL_BASE)).ok) break; } catch { /* still starting */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  context = await chromium.launchPersistentContext(path.join(work, 'profile'), { viewport: { width: 1280, height: 800 } });
  await returningStudent(context);
  page = context.pages()[0] ?? (await context.newPage());
  page.on('pageerror', (error) => pageErrors.push(`${error.message}${error.stack ? `\n${error.stack}` : ''}`));
  await page.goto(URL_BASE);
});

after(async () => {
  await context?.close().catch(() => undefined);
  try { if (server) process.kill(-server.pid); } catch { /* already stopped */ }
  fs.rmSync(work, { recursive: true, force: true });
});

test('the worker lists every file and leaves out itself', () => {
  const worker = fs.readFileSync(path.join(site, 'sw.js'), 'utf8');
  assert.doesNotMatch(worker, /__VERSION__|__FILES__/);
  const files = JSON.parse(worker.match(/const FILES = (\[.*\]);/)[1]);
  for (const wanted of ['./index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png']) assert.ok(files.includes(wanted), wanted);
  assert.ok(files.some((file) => file.includes('pdf.worker')), 'PDFs can be read offline');
  assert.ok(files.some((file) => file.endsWith('.woff2')), 'the fonts are included');
  assert.ok(!files.includes('./sw.js'));
  assert.ok(!files.some((file) => file.includes('study-voice/') || file.includes('ort-wasm')), 'the core download excludes all optional voice runtime assets');
  for (const file of files) assert.ok(fs.existsSync(path.join(site, file)), file);
});

test('the site can be installed', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(site, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './', 'it works from the site\'s folder on GitHub Pages');
  assert.deepEqual(manifest.icons.map((icon) => icon.sizes), ['192x192', '512x512']);
});

test('Settings says when the site is ready for offline use', async () => {
  await page.getByLabel('Course name').fill('Offline course');
  await page.getByRole('button', { name: 'Create course' }).click();
  await page.getByRole('heading', { name: 'Offline course' }).waitFor();
  await nav('Settings');
  await page.getByTestId('offline-status').getByText('opens without internet').waitFor();
  await page.getByTestId('install-help').or(page.getByRole('button', { name: 'Install Study Forge' })).first().waitFor();
  await page.screenshot({ path: path.join(shots, 'settings-offline.png'), fullPage: true });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
});

test('with no internet, the site opens, reloads on an inner screen, and says it is offline', async () => {
  await context.setOffline(true);
  await page.getByTestId('offline-notice').waitFor();
  await page.reload();
  await page.getByTestId('offline-notice').waitFor();
  await page.getByRole('heading', { name: 'Settings' }).waitFor();
  await page.goto(`${URL_BASE}#/planner`);
  await page.getByRole('heading', { name: 'Planner', exact: true }).waitFor();
  await page.screenshot({ path: path.join(shots, 'offline-planner.png') });
});

test('a first visit to a separately loaded tool also works offline', async () => {
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  for (const [route, label] of [
    ['calendar/my-schedule', 'My Schedule'],
    ['notes/citations', 'Citation generator'],
    ['help', 'Study Forge Academy'],
  ]) {
    await page.goto(`${URL_BASE}#/${route}`);
    await page.getByRole('heading', { name: label, level: 1, exact: true }).waitFor();
  }
  await page.goto(`${URL_BASE}#/planner`);
  await page.getByRole('heading', { name: 'Planner', level: 1, exact: true }).waitFor();
});

test('work saves with no internet and is still there afterward', async () => {
  await page.getByRole('button', { name: 'Add item' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Written offline');
  await page.getByRole('button', { name: 'Save item' }).click();
  await page.getByRole('link', { name: 'Written offline' }).waitFor();
  await nav('Flashcards');
  await page.getByLabel('New deck').fill('Offline deck');
  await page.getByRole('button', { name: 'Create deck' }).click();
  await page.getByRole('heading', { name: 'Offline deck' }).waitFor();
  await page.getByLabel('Front', { exact: true }).fill('Question');
  await page.getByLabel('Back', { exact: true }).fill('Answer');
  await page.getByRole('button', { name: 'Add card' }).click();
  await page.getByTestId('card-row').waitFor();
  await page.getByRole('link', { name: 'Review 1 due' }).click();
  await page.getByRole('button', { name: 'Reveal answer' }).click();
  await page.getByRole('group', { name: 'How well did you remember it?' }).getByRole('button', { name: /^Good/ }).click();
  await page.getByRole('heading', { name: 'All done' }).waitFor();
  await nav('Practice');
  await page.getByRole('heading', { name: 'Practice', exact: true }).waitFor();
  await nav('Study');
  await page.getByRole('heading', { name: 'Study', exact: true }).first().waitFor();
  await nav('Today');
  await page.getByTestId('day-summary').waitFor();
  await page.reload();
  await page.getByTestId('tile-due').waitFor();
  assert.ok(await page.getByTestId('tile-due').isVisible());
  await nav('Planner');
  await page.getByRole('link', { name: 'Written offline' }).waitFor();
});

test('a PDF added offline opens offline, which needs its reader to be saved too', async () => {
  await nav('Library');
  await page.getByTestId('file-input').setInputFiles({ name: 'offline.pdf', mimeType: 'application/pdf', buffer: Buffer.from(PDF) });
  await page.getByRole('link', { name: 'offline.pdf' }).click();
  await page.locator('canvas').first().waitFor();
});

test('signing in with no internet explains why it can\'t', async () => {
  await page.getByRole('navigation', { name: 'Account' }).getByRole('link', { name: 'Log In / Sign Up', exact: true }).click();
  await page.getByLabel('Email').fill('dana@school.edu');
  await page.getByLabel('Password', { exact: true }).fill('long enough now');
  await page.getByRole('main').getByRole('button', { name: 'Log in', exact: true }).click();
  await page.getByTestId('auth-problems').getByText("can't reach the internet").waitFor();
});

test('reconnecting clears the notice', async () => {
  await context.setOffline(false);
  await page.getByTestId('offline-notice').waitFor({ state: 'detached' });
});

test('a fresh phone profile reopens a saved class PDF after restarting offline', async () => {
  const profile = path.join(work, 'phone-profile');
  const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
  let mobile;
  const errors = [];
  const launch = async () => {
    mobile = await chromium.launchPersistentContext(profile, phone);
    const screen = mobile.pages()[0] ?? await mobile.newPage();
    screen.on('pageerror', (error) => errors.push(error.message));
    return screen;
  };

  try {
    const online = await launch();
    // Only seed the first launch: the new browser must retain the welcome/terms state itself.
    await returningStudent(mobile);
    await online.goto(`${URL_BASE}#/courses`);
    await tools(online, 'Plan').getByRole('link', { name: 'Courses', exact: true }).waitFor();
    await revealCourseForm(online);
    await online.getByLabel('Course name').fill('Phone Biology');
    await online.getByRole('button', { name: 'Create course', exact: true }).click();
    await online.getByRole('heading', { name: 'Phone Biology', exact: true }).waitFor();
    const file = online.getByRole('region', { name: 'Files', exact: true });
    await file.getByTestId('file-input').setInputFiles({
      name: 'Biology syllabus.pdf', mimeType: 'application/pdf', buffer: Buffer.from(PDF),
    });
    await file.getByRole('link', { name: 'Biology syllabus.pdf', exact: true }).waitFor();
    await online.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await mobile.close();

    const offline = await launch();
    await mobile.setOffline(true);
    await offline.goto(URL_BASE);
    await offline.getByTestId('offline-notice').waitFor();
    await openTool(offline, 'Courses');
    await offline.getByText('Phone Biology', { exact: true }).click();
    await offline.getByRole('region', { name: 'Files', exact: true })
      .getByRole('link', { name: 'Biology syllabus.pdf', exact: true }).click();
    await offline.locator('canvas').first().waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await mobile?.close().catch(() => undefined);
  }
});

test('a new version waits for the student, and refreshing keeps their work', async () => {
  fs.appendFileSync(path.join(site, 'sw.js'), '\n// pretend new version\n');
  await page.goto(`${URL_BASE}#/planner`);
  await page.reload();
  const notice = page.getByTestId('update-notice');
  await notice.waitFor({ timeout: 20000 });
  await page.getByRole('link', { name: 'Written offline' }).waitFor();
  await page.screenshot({ path: path.join(shots, 'update-notice.png') });
  await page.getByRole('button', { name: 'Refresh now' }).click();
  await notice.waitFor({ state: 'detached' });
  await page.getByRole('link', { name: 'Written offline' }).waitFor();
  assert.equal(await page.evaluate(() => caches.keys().then((names) => names.filter((name) => name.startsWith('study-forge-')).length)), 1, 'the old copy is cleaned up');
});

test('a new version already downloading when the page starts is still offered', async () => {
  // Refreshing while a new version downloads used to mean no offer at all, until another refresh later.
  const tab = await context.newPage();
  await tab.addInitScript(() => {
    const register = navigator.serviceWorker.register.bind(navigator.serviceWorker);
    navigator.serviceWorker.register = async (...args) => {
      const registration = await register(...args);
      // Hand the page its registration only once the download is under way and already announced,
      // which is what a refresh in the middle of a download gives it.
      const announced = new Promise((resolve) => registration.addEventListener('updatefound', resolve, { once: true }));
      await registration.update();
      await announced;
      window.__alreadyDownloading = Boolean(registration.installing);
      return registration;
    };
  });
  fs.appendFileSync(path.join(site, 'sw.js'), '\n// pretend second new version\n');
  await tab.goto(`${URL_BASE}#/planner`);
  await tab.getByTestId('update-notice').waitFor({ timeout: 20000 });
  assert.equal(await tab.evaluate(() => window.__alreadyDownloading), true, 'the download had begun before the page could listen');
  await tab.getByRole('button', { name: 'Refresh now' }).click();
  await tab.getByTestId('update-notice').waitFor({ state: 'detached' });
  await tab.close();
});

test('the Help menu checks for a new version and refreshes to it, and is the only place that does', async () => {
  await page.goto(URL_BASE);
  await page.reload();
  const help = page.getByRole('button', { name: 'Help', exact: true });
  const check = page.getByTestId('help-update');
  await help.click();
  await check.click();
  // The menu stays open, so the answer shows right where it was asked.
  await check.filter({ hasText: 'You have the newest version.' }).waitFor();
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 360, height: 740 });
  await page.getByTestId('topbar-more').click();
  assert.equal(await page.getByTestId('topbar-more-menu').getByText('Check for updates').count(), 0, 'not repeated in ⋯ More');
  await page.keyboard.press('Escape');
  fs.appendFileSync(path.join(site, 'sw.js'), '\n// pretend third new version\n');
  await help.click();
  await check.click();
  await check.filter({ hasText: 'Refresh to the new version' }).waitFor({ timeout: 20000 });
  const box = await page.getByTestId('help-menu').boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 360, 'the menu stays on a small phone');
  await Promise.all([page.waitForEvent('load'), check.click()]);
  await page.setViewportSize({ width: 1280, height: 800 });
  await help.waitFor();
});

test('a browser that blocks the offline worker still hears about a new version and can refresh to it', async () => {
  const browser = await chromium.launch();
  const index = path.join(site, 'index.html');
  const published = fs.readFileSync(index, 'utf8');
  try {
    const blocked = await browser.newContext();
    await returningStudent(blocked);
    // What a private window or an app's built-in browser does.
    await blocked.addInitScript(() => {
      ServiceWorkerContainer.prototype.register = () => Promise.reject(new TypeError('blocked'));
    });
    const tab = await blocked.newPage();
    const errors = [];
    tab.on('pageerror', (error) => errors.push(error.message));
    await tab.goto(URL_BASE);
    const help = tab.getByRole('button', { name: 'Help', exact: true });
    const check = tab.getByTestId('help-update');
    await help.click();
    await check.click();
    await check.filter({ hasText: 'You have the newest version.' }).waitFor();
    // The next version's main file has a new name.
    const name = published.match(/assets\/(index-[^"]+)\.js/)[1];
    fs.copyFileSync(path.join(site, 'assets', `${name}.js`), path.join(site, 'assets', `${name}-next.js`));
    fs.writeFileSync(index, published.replace(`${name}.js`, `${name}-next.js`));
    await check.click();
    await check.filter({ hasText: 'Refresh to the new version' }).waitFor();
    await tab.getByRole('button', { name: 'Refresh now', exact: true }).waitFor();
    await Promise.all([tab.waitForEvent('load'), check.click()]);
    assert.equal(await tab.locator(`script[src*="${name}-next.js"]`).count(), 1, 'it is on the new version');
    await help.click();
    await check.filter({ hasText: 'Check for updates' }).waitFor();
    // No internet is said plainly, rather than claiming this is the newest.
    await blocked.setOffline(true);
    await check.click();
    await check.filter({ hasText: "Couldn't check." }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    fs.writeFileSync(index, published);
    await browser.close();
  }
});

test('no uncaught errors happened during the whole run', () => {
  assert.deepEqual(pageErrors, []);
});
