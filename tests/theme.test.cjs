// The look: one two-way sun/moon button at the top, and the automatic options only in Settings.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const PORT = Number(process.env.SF_THEME_PORT || 4223);
const URL_BASE = `http://localhost:${PORT}/`;
let server;
let context;
let page;
let work;
const pageErrors = [];
const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
const toggle = () => page.getByTestId('theme-toggle');
const radio = (name) => page.getByRole('radio', { name, exact: true });
// The radios are visually hidden behind their labels, so a student taps the label.
const choose = (name) => page.locator('label.segment').filter({ hasText: new RegExp(`^${name}$`) }).click();

before(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'study-forge-theme-'));
  server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', ...(process.env.SF_THEME_DIST ? ['--outDir', process.env.SF_THEME_DIST] : [])], { cwd: path.join(__dirname, '..'), stdio: 'ignore', detached: true });
  for (let attempt = 0; attempt < 100; attempt++) {
    try { await fetch(URL_BASE); break; } catch { await new Promise((resolve) => setTimeout(resolve, 150)); }
  }
  context = await chromium.launchPersistentContext(path.join(work, 'main'), { viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', timezoneId: 'America/New_York', colorScheme: 'light' });
  await returningStudent(context);
  page = context.pages()[0] ?? (await context.newPage());
  page.setDefaultTimeout(15000);
  page.on('pageerror', (error) => pageErrors.push(`${error.message}${error.stack ? `\n${error.stack}` : ''}`));
  // Noon in New York on 11 November 2026: the sun is up (it sets about 4:43 pm).
  await page.clock.install({ time: new Date('2026-11-11T12:00:00-05:00') });
  await page.goto(`${URL_BASE}#/notes`);
});

after(async () => {
  await context?.close();
  try { process.kill(-server.pid); } catch { /* already stopped */ }
  fs.rmSync(work, { recursive: true, force: true });
});

test('sunrise and sunset are worked out correctly, with no lookup', async () => {
  const { sunMinutesUtc, sunDay, isDarkAt, nextChangeMs, suggestPlace, resolveLook } = await import('../src/data/sunRules.ts');
  // New York, 11 Nov 2026: about 6:37 am and 4:43 pm Eastern (11:37 and 21:43 UTC).
  const ny = sunMinutesUtc(2026, 11, 11, 40.71, -74.01);
  assert.ok(Math.abs(ny.rise - (11 * 60 + 37)) <= 4, `sunrise ${ny.rise}`);
  assert.ok(Math.abs(ny.set - (21 * 60 + 43)) <= 4, `sunset ${ny.set}`);
  // Midsummer is much longer than midwinter, so the schedule moves through the year.
  const june = sunMinutesUtc(2026, 6, 21, 40.71, -74.01);
  assert.ok(june.set - june.rise > ny.set - ny.rise + 240);
  // Far north: no sunrise in December, no sunset in June.
  assert.equal(sunMinutesUtc(2026, 12, 21, 78, 15).always, 'dark');
  assert.equal(sunMinutesUtc(2026, 6, 21, 78, 15).always, 'light');
  const sun = { riseMs: 1000, setMs: 5000 };
  assert.deepEqual([isDarkAt(500, sun), isDarkAt(1000, sun), isDarkAt(4999, sun), isDarkAt(5000, sun)], [true, false, false, true]);
  assert.equal(nextChangeMs(500, sun), 1000);
  assert.equal(nextChangeMs(2000, sun), 5000);
  assert.ok(sunDay(new Date(2026, 10, 11, 12), { lat: 40.71, lon: -74.01 }).riseMs > 0);
  assert.equal(suggestPlace('America/Chicago', -360).name, 'Chicago');
  const guess = suggestPlace('Some/Unknown', -300);
  assert.ok(guess.lon < -70 && guess.lon > -80, `falls back to a city at about the same clock time, got ${guess.name}`);
  // Light and Dark are just that. Under an automatic choice, the button's override wins.
  assert.equal(resolveLook('light', 'dark', true, true), 'light');
  assert.equal(resolveLook('system', null, true, false), 'dark');
  assert.equal(resolveLook('sun', null, true, false), 'light');
  assert.equal(resolveLook('sun', 'dark', false, false), 'dark');
});

test('the moon switches to dark and the sun switches back, in one tap, without going anywhere', async () => {
  assert.equal(await theme(), 'light');
  assert.equal(await toggle().getAttribute('data-shows'), 'moon');
  assert.equal(await toggle().getAttribute('aria-label'), 'Switch to Dark Mode');
  const where = page.url();
  await toggle().click();
  assert.equal(await theme(), 'dark');
  assert.equal(await toggle().getAttribute('data-shows'), 'sun');
  assert.equal(await toggle().getAttribute('aria-label'), 'Switch to Light Mode');
  assert.equal(page.url(), where, 'it never opens Settings');
  assert.equal(await page.getByRole('menu').count(), 0);
  // Many taps only ever give light or dark, never an automatic mode.
  const seen = new Set();
  for (let tap = 0; tap < 5; tap++) {
    await toggle().click();
    seen.add(`${await theme()}:${await page.evaluate(() => localStorage.getItem('study-forge-theme'))}`);
  }
  assert.deepEqual([...seen].sort(), ['dark:dark', 'light:light']);
  assert.equal(await page.getByTestId('theme-toggle').count(), 1, 'one button');
});

test('Settings offers Light, Dark, Match Device and Sunrise/Sunset in one place', async () => {
  await page.goto(`${URL_BASE}#/settings/all`);
  for (const name of ['Light', 'Dark', 'Match Device', 'Sunrise/Sunset']) assert.equal(await radio(name).count(), 1, name);
  assert.equal(await page.getByRole('heading', { name: 'Appearance' }).count(), 1);
});

test('Match Device follows the device, and the button overrides it until Settings is used again', async () => {
  await choose('Match Device');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  // Manual override: dark while the device is light.
  await toggle().click();
  assert.equal(await theme(), 'dark');
  assert.equal(await radio('Match Device').isChecked(), true, 'the preference itself is unchanged');
  await page.getByTestId('theme-override').getByText(/Match Device is paused/).waitFor();
  // The device changing doesn't undo what the student chose.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForTimeout(200);
  assert.equal(await theme(), 'dark');
  await page.reload();
  assert.equal(await theme(), 'dark', 'the override survives a reload');
  await page.getByTestId('theme-override').getByRole('button', { name: 'Go back to Match Device' }).click();
  assert.equal(await theme(), 'light');
  assert.equal(await page.getByTestId('theme-override').count(), 0);
});

test('Sunrise/Sunset is light by day and turns dark at sunset by itself', async () => {
  await choose('Sunrise/Sunset');
  assert.equal(await theme(), 'light', 'noon is daytime');
  const times = await page.getByTestId('sun-times').innerText();
  assert.match(times, /Today in New York: light from 6:3\d AM, dark from 4:4\d PM/);
  assert.match(times, /your location was never asked for/);
  // Five hours later it's past sunset.
  await page.clock.fastForward('05:00:00');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  // A different city changes the schedule: it's still daytime in Los Angeles.
  await page.getByLabel('City for sunrise and sunset').selectOption('Los Angeles');
  assert.equal(await theme(), 'light');
  await page.getByLabel('City for sunrise and sunset').selectOption('New York');
  assert.equal(await theme(), 'dark');
});

test('the button overrides Sunrise/Sunset too, and it does not change back unexpectedly', async () => {
  await toggle().click();
  assert.equal(await theme(), 'light', 'light in the evening, because the student chose it');
  await page.getByTestId('theme-override').getByText(/Sunrise\/Sunset is paused/).waitFor();
  await page.clock.fastForward('14:00:00'); // through the night and past the next sunrise
  assert.equal(await theme(), 'light');
  await toggle().click();
  assert.equal(await theme(), 'dark');
  await page.clock.fastForward('12:00:00');
  assert.equal(await theme(), 'dark', 'still what the student chose');
  assert.equal(await radio('Sunrise/Sunset').isChecked(), true);
  // Picking the preference again returns to the schedule.
  await page.getByTestId('theme-override').getByRole('button', { name: 'Go back to Sunrise/Sunset' }).click();
  assert.equal(await page.getByTestId('theme-override').count(), 0);
});

test('the right look is applied before the app loads, so nothing flashes', async () => {
  await choose('Dark');
  // With the app's own code held back, only the first lines of the page can have set the look.
  await page.route('**/assets/*.js', (route) => route.abort());
  await page.reload();
  assert.equal(await theme(), 'dark');
  await page.evaluate(() => { localStorage.setItem('study-forge-theme', 'sun'); localStorage.setItem('study-forge-theme-override', 'light'); });
  await page.reload();
  assert.equal(await theme(), 'light', 'an override is honoured on the first paint too');
  await page.evaluate(() => {
    localStorage.removeItem('study-forge-theme-override');
    const now = Date.now();
    // Sunrise 8 hours ago, sunset 2 hours ago: it is night.
    localStorage.setItem('study-forge-theme-sun', JSON.stringify({ rise: now - 8 * 3600000, set: now - 2 * 3600000, always: null }));
  });
  await page.reload();
  assert.equal(await theme(), 'dark');
  await page.unroute('**/assets/*.js');
});

test('the look is the same on every page, including signing in, and works on a phone', async () => {
  await page.evaluate(() => { localStorage.setItem('study-forge-theme', 'dark'); localStorage.removeItem('study-forge-theme-override'); });
  const dark = [];
  for (const route of ['', 'courses', 'cards', 'practice', 'planner', 'calendar', 'library', 'record', 'settings', 'auth', 'welcome']) {
    await page.goto(`${URL_BASE}#/${route}`);
    await page.reload();
    await page.locator('h1, h2').first().waitFor();
    const colour = await page.evaluate(() => getComputedStyle(document.body).backgroundColor.match(/\d+/g).slice(0, 3).map(Number));
    dark.push([route, colour.reduce((sum, part) => sum + part, 0) < 200]);
  }
  assert.deepEqual(dark.filter(([, isDark]) => !isDark), [], 'every page is dark');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${URL_BASE}#/notes`);
  // A phone signed out keeps light and dark under ⋯ More, two taps away.
  const more = page.getByTestId('topbar-more');
  await more.waitFor();
  const box = await more.boundingBox();
  assert.ok(box.width >= 40 && box.height >= 40 && box.x >= 0 && box.x + box.width <= 390, 'the button is on screen and large enough to tap');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, 'no sideways scroll');
  await more.click();
  await page.getByTestId('more-theme').click();
  assert.equal(await theme(), 'light');
  await page.setViewportSize({ width: 1280, height: 900 });
});

test('dates and times are written the way the student chose, with the device clock underneath', async () => {
  const { formatDay, formatClockTime, sampleDate, formatWhen } = await import('../src/data/dateFormat.ts');
  assert.equal(sampleDate('mdy'), '11/25/2026');
  assert.equal(sampleDate('dmy'), '25/11/2026');
  assert.equal(sampleDate('ymd'), '2026-11-25');
  assert.equal(formatClockTime('16:30', '12'), '4:30 PM');
  assert.equal(formatClockTime('16:30', '24'), '16:30');
  assert.equal(formatClockTime('00:05', '12'), '12:05 AM');
  assert.equal(formatClockTime('00:05', '24'), '00:05');
  assert.equal(formatDay('2026-11-25', { weekday: 'short', month: 'short', day: 'numeric' }, 'mdy'), 'Wed, Nov 25');
  assert.equal(formatDay('2026-11-25', { weekday: 'short', month: 'short', day: 'numeric' }, 'dmy'), 'Wed 25 Nov');
  // A stored calendar day is the same day in every time zone.
  assert.equal(formatDay('2026-01-01', { month: 'short', day: 'numeric' }, 'mdy'), 'Jan 1');
  assert.equal(formatWhen(Date.UTC(2026, 10, 25, 21, 5), { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }, 'mdy', '24'), '21:05');

  // In the app: a planner deadline and a class time change format, everywhere, at once.
  await page.goto(`${URL_BASE}#/planner`);
  await page.getByRole('button', { name: 'Add item' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Lab report');
  await page.getByLabel('Due date', { exact: true }).fill('2026-11-25');
  await page.getByLabel('Due time (optional)').fill('16:30').catch(() => {});
  await page.getByRole('button', { name: 'Save item' }).click();
  await page.getByRole('heading', { name: 'Planner', exact: true }).waitFor();
  const row = page.getByText('Lab report').locator('xpath=ancestor::li[1]');
  await page.goto(`${URL_BASE}#/settings/all`);
  await page.locator('[data-testid=date-format] label.segment').filter({ hasText: /^Day\/Month\/Year/ }).click();
  await page.locator('[data-testid=date-format] label.segment').filter({ hasText: /^24-hour/ }).click();
  assert.match(await page.getByTestId('date-format-now').innerText(), /time zone \(America\/New York\)/);
  await page.goto(`${URL_BASE}#/planner`);
  await row.waitFor();
  const dmy = await row.innerText();
  assert.match(dmy, /25 Nov/, `day first: ${dmy}`);
  if (/16:30|4:30/.test(dmy)) assert.match(dmy, /16:30/);
  await page.goto(`${URL_BASE}#/settings/all`);
  await page.locator('[data-testid=date-format] label.segment').filter({ hasText: /^Month\/Day\/Year/ }).click();
  await page.locator('[data-testid=date-format] label.segment').filter({ hasText: /^12-hour/ }).click();
  await page.goto(`${URL_BASE}#/planner`);
  const mdy = await row.innerText();
  assert.match(mdy, /Nov 25/, `month first: ${mdy}`);
  if (/16:30|4:30/.test(mdy)) assert.match(mdy, /4:30 PM/);
  // It's remembered.
  await page.reload();
  assert.match(await row.innerText(), /Nov 25/);
});

test('no uncaught errors happened during the whole run', () => {
  assert.deepEqual(pageErrors, []);
});

test('heading and button alignments are independent, persist, and work on a narrow phone', async () => {
  const options = (name, option) => page.getByRole('radiogroup', { name }).locator('label.segment').filter({ hasText: new RegExp('^' + option + '$') });
  const style = (selector, name) => page.locator(selector).evaluate((element, prop) => getComputedStyle(element)[prop], name);
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto(URL_BASE + '#/settings/appearance');
  await page.getByRole('heading', { name: 'Heading alignment' }).waitFor();
  assert.equal(await options('Heading alignment', 'Center').getAttribute('data-chosen'), 'true');
  assert.equal(await options('Button alignment', 'Center').getAttribute('data-chosen'), 'true');
  await options('Heading alignment', 'Right').click();
  await options('Button alignment', 'Left').click();
  await page.reload();
  assert.equal(await options('Heading alignment', 'Right').getAttribute('data-chosen'), 'true');
  assert.equal(await options('Button alignment', 'Left').getAttribute('data-chosen'), 'true');
  await page.goto(URL_BASE + '#/courses');
  await page.locator('.workspace-page-head h1').waitFor();
  assert.equal(await style('.workspace-page-head h1', 'textAlign'), 'right');
  assert.equal(await style('.new-course-actions', 'justifyContent'), 'flex-start');
  await page.goto(URL_BASE + '#/settings/appearance');
  await options('Heading alignment', 'Left').click();
  await options('Button alignment', 'Right').click();
  await page.goto(URL_BASE + '#/planner');
  await page.locator('.workspace-page-head h1').waitFor();
  assert.equal(await style('.workspace-page-head h1', 'textAlign'), 'left');
  assert.equal(await style('.workspace-page-head', 'justifyContent'), 'flex-end');
  await page.goto(URL_BASE + '#/settings/appearance');
  await options('Heading alignment', 'Center').click();
  await options('Button alignment', 'Center').click();
  await page.goto(URL_BASE + '#/');
  const start = page.getByTestId('start-studying');
  await start.waitFor();
  assert.equal(await style('[data-testid=start-studying]', 'justifyContent'), 'center');
  const container = await start.boundingBox();
  const button = await start.getByRole('link', { name: /^(Start studying|Work on|Study for):/ }).boundingBox();
  assert.ok(Math.abs(button.x + button.width / 2 - container.x - container.width / 2) <= 2);
  assert.equal(await style('.today-hero h1', 'textAlign'), 'center');
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  assert.equal(fits, true);
});

test('reading spacing and width change the readable preview without modifying the file', async () => {
  await page.setViewportSize({ width: 1000, height: 760 });
  const original = 'Readable sample for testing line spacing, without altering the saved file.';
  await page.goto(URL_BASE + '#/settings/appearance');
  const chooseReading = (label, option) => page.getByRole('radiogroup', { name: label }).locator('label.segment').filter({ hasText: new RegExp('^' + option + '$') }).click();
  await chooseReading('Reading line spacing', 'Double');
  await chooseReading('Reading width', 'Focused');
  await page.goto(URL_BASE + '#/library');
  await page.getByTestId('file-input').setInputFiles({ name: 'Reading appearance.txt', mimeType: 'text/plain', buffer: Buffer.from(original) });
  await page.getByRole('link', { name: 'Reading appearance.txt', exact: true }).click();
  const preview = page.locator('.text-view');
  await preview.waitFor();
  const display = await preview.evaluate(el => {
    const style = getComputedStyle(el);
    return { line: parseFloat(style.lineHeight), font: parseFloat(style.fontSize), width: el.clientWidth, parent: el.parentElement.clientWidth };
  });
  assert.equal(display.line, display.font * 2);
  assert.ok(display.parent - display.width > 30);
  assert.equal(await preview.textContent(), original);
  await page.reload();
  assert.equal(await preview.textContent(), original);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.readingSpacing), 'double');
  await page.goto(URL_BASE + '#/settings/appearance');
  await chooseReading('Reading line spacing', 'Default lines');
  await chooseReading('Reading width', 'Full width');
});

test('color preferences combine across screens, survive reload, and reset without changing Dark Mode', async () => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(URL_BASE + '#/settings/appearance');
  const chooseIn = (name, label) => page.getByRole('radiogroup', { name, exact: true }).locator('label.segment').filter({ hasText: new RegExp('^' + label + '$') }).click();
  await choose('Dark');
  await chooseIn('Accent color', 'Purple');
  await chooseIn('Background', 'Neutral / Ink black');
  await chooseIn('Interface contrast', 'Stronger contrast');
  await chooseIn('Reading font', 'Book serif');
  const sample = await page.getByTestId('appearance-preview').evaluate(el => ({
    background: getComputedStyle(el).backgroundColor,
    accent: getComputedStyle(el.querySelector('.appearance-preview-button')).backgroundColor,
    readingFont: getComputedStyle(el.querySelector('.appearance-reading-sample')).fontFamily,
  }));
  assert.equal(sample.background, 'rgb(8, 9, 11)');
  assert.equal(sample.accent, 'rgb(139, 82, 211)');
  assert.match(sample.readingFont, /Georgia/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.goto(URL_BASE + '#/courses');
  await page.locator('main h1').waitFor();
  await page.reload();
  await page.locator('main h1').waitFor();
  const root = await page.evaluate(() => ({ ...document.documentElement.dataset }));
  assert.deepEqual([root.theme, root.accent, root.canvasTone, root.contrast, root.readingFont], ['dark','purple','neutral','strong','serif']);
  await page.goto(URL_BASE + '#/settings/appearance');
  await page.getByRole('button', { name: 'Reset colors and contrast' }).click();
  const reset = await page.evaluate(() => ({ ...document.documentElement.dataset }));
  assert.deepEqual([reset.theme, reset.accent, reset.canvasTone, reset.contrast, reset.readingFont], ['dark','teal','classic','standard','serif']);
  await chooseIn('Reading font', 'Study Forge font');
  await choose('Light');
});

test('all preset combinations keep text, buttons and focus readable', async () => {
  await page.goto(URL_BASE + '#/settings/appearance');
  const result = await page.evaluate(() => {
    const root = document.documentElement;
    const original = { ...root.dataset };
    function luminance(hex) {
      let color = hex.trim().slice(1);
      if (color.length === 3) color = Array.from(color, value => value + value).join('');
      const rgb = color.match(/.{2}/g).map(value => parseInt(value, 16) / 255);
      const linear = rgb.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
      return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
    }
    const checks = [];
    let combos = 0;
    for (const theme of ['light','dark']) for (const accent of ['teal','purple','violet','lime','blue','cobalt','red','rose','amber'])
      for (const canvasTone of ['classic','neutral','navy','pine','warm','lavender']) for (const contrast of ['standard','strong']) {
        Object.assign(root.dataset, {theme,accent,canvasTone,contrast});
        const vars = getComputedStyle(root);
        combos++;
        for (const [a,b,min] of [
          ['paper','ground',4.5], ['paper','raised',4.5], ['muted','ground',4.5], ['muted','raised',4.5],
          ['accent-text','ground',4.5], ['accent-text','raised',4.5], ['accent-text','accent-soft',4.5],
          ['on-accent','accent',4.5], ['on-accent','accent-hover',4.5], ['accent','ground',3], ['accent','raised',3],
        ]) {
          const nums = [a,b].map(key => luminance(vars.getPropertyValue('--' + key))).sort((x,y)=>y-x);
          const ratio = (nums[0]+.05)/(nums[1]+.05);
          if (!(ratio >= min)) checks.push([theme,accent,canvasTone,contrast,a,b,ratio]);
        }
      }
    Object.assign(root.dataset, original);
    return {combos,checks};
  });
  assert.equal(result.combos, 216);
  assert.deepEqual(result.checks, []);
});

test('personal start page respects explicit links and Today shortcuts can change or disappear', async () => {
  await page.setViewportSize({ width: 800, height: 740 });
  await page.goto(URL_BASE + '#/library');
  await page.getByTestId('file-input').setInputFiles({ name: 'My dashboard.txt', mimeType: 'text/plain', buffer: Buffer.from('Set up a dashboard with one real resource.') });
  await page.getByRole('link', { name: 'My dashboard.txt', exact: true }).waitFor();
  const setOption = (name, label) => page.getByRole('radiogroup', { name, exact: true }).locator('label.segment').filter({ hasText: new RegExp('^' + label + '$') }).click();
  await page.goto(URL_BASE + '#/settings/appearance');
  await setOption('Start page', 'Planner');
  await setOption('Today quick actions', 'Studying');
  await page.goto(URL_BASE);
  await page.getByRole('heading', { name: 'Planner', exact: true }).waitFor();
  await page.goto(URL_BASE + '#/cards');
  assert.match(page.url(), /#\/cards$/);
  await page.goto(URL_BASE + '#/');
  const shortcuts = page.getByRole('navigation', { name: 'Quick actions' });
  await shortcuts.getByRole('link', { name: 'Open flashcards' }).waitFor();
  assert.equal(await shortcuts.getByRole('link', { name: 'Add a deadline' }).count(), 0);
  await page.goto(URL_BASE + '#/settings/appearance');
  await setOption('Today quick actions', 'Hide quick actions');
  await page.goto(URL_BASE + '#/');
  await page.getByRole('heading', { name: /^Today:/ }).waitFor();
  assert.equal(await shortcuts.count(), 0);
  await page.goto(URL_BASE + '#/settings/appearance');
  await setOption('Start page', 'Today');
  await setOption('Today quick actions', 'Everyday');
});

test('Navy and black is optional and keeps appearance controls independently adjustable', async () => {
  await page.goto(URL_BASE + '#/settings/appearance');
  const preset = page.getByRole('button', { name: 'Navy & black' });
  assert.equal(await preset.getAttribute('aria-pressed'), 'false');
  await preset.click();
  const root = await page.evaluate(() => ({ ...document.documentElement.dataset }));
  assert.deepEqual([root.theme, root.accent, root.canvasTone], ['dark', 'cobalt', 'neutral']);
  assert.equal(await preset.getAttribute('aria-pressed'), 'true');
  await page.getByRole('radiogroup', { name: 'Background' }).locator('label.segment').filter({ hasText: /^Midnight navy$/ }).click();
  assert.equal(await preset.getAttribute('aria-pressed'), 'false');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.accent), 'cobalt');
  await page.getByRole('button', { name: 'Reset colors and contrast' }).click();
  await choose('Light');
});

test('Quick looks give distinct dark, light, and device-matched choices without changing unrelated preferences', async () => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto(URL_BASE + '#/settings/appearance');
  const looks = page.getByRole('group', { name: 'Quick looks', exact: true });
  assert.equal(await looks.getByRole('button').count(), 12);
  for (const [name, theme] of [['Dark palettes',7],['Light palettes',3],['Follow the device',2]]) {
    assert.equal(await looks.getByRole('group', { name }).getByRole('button').count(), theme);
  }
  for (const name of ['Green & black', 'Navy & violet', 'Red & pine']) assert.equal(await looks.getByRole('button', { name }).count(), 1);
  await looks.getByRole('button', { name: 'Red & pine' }).click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.canvasTone), 'pine');
  const align = (name, choice) => page.getByRole('radiogroup', { name }).locator('label.segment').filter({ hasText: new RegExp('^' + choice + '$') }).click();
  await align('Heading alignment', 'Right');
  await align('Button alignment', 'Left');
  const paper = looks.getByRole('button', { name: 'Paper & amber' });
  await paper.click();
  assert.equal(await paper.getAttribute('aria-pressed'), 'true');
  const look = () => page.evaluate(() => {
    const { accent, canvasTone, theme, headingAlignment, buttonAlignment } = document.documentElement.dataset;
    return { accent, canvasTone, theme, headingAlignment, buttonAlignment };
  });
  assert.deepEqual(await look(), { accent: 'amber', canvasTone: 'warm', theme: 'light', headingAlignment: 'right', buttonAlignment: 'left' });
  const classic = looks.getByRole('button', { name: 'Classic teal' });
  await classic.click();
  await page.reload();
  assert.equal(await classic.getAttribute('aria-pressed'), 'true');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  assert.equal((await look()).accent, 'teal');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await page.emulateMedia({ colorScheme: 'light' });
  await choose('Light');
  await align('Heading alignment', 'Center');
  await align('Button alignment', 'Center');
});
