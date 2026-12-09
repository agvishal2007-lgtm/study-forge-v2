const { mainTab, tools, openTool, revealCourseForm } = require('./workspace-navigation.cjs');
// Signing in is its own page. None of the student dashboard may follow a student onto it, and the
// dashboard must keep every control that was moved off it.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright');
const { AGREEMENT_VERSION } = require('./returningStudent.cjs');

const PORT = 4213;
const URL_BASE = `http://localhost:${PORT}/`;
// Every address a student can arrive at an account by.
const WAYS_IN = ['/auth', '/login', '/signup', '/sign-in', '/sign-up', '/forgot-password', '/forgot-email', '/account-recovery'];
let server;
let browser;
const pageErrors = [];

const open = async (viewport, theme, firstVisit = false, agreed = !firstVisit) => {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  page.setDefaultTimeout(15000);
  page.on('pageerror', (error) => pageErrors.push(`${error.message}${error.stack ? `\n${error.stack}` : ''}`));
  if (!firstVisit) {
    // Most of these tests are a student who has been here before, not a brand-new visitor.
    await page.addInitScript(() => {
      try { localStorage.setItem('study-forge-seen-welcome', 'yes'); } catch { /* private window */ }
    });
  }
  if (agreed) {
    await page.addInitScript((version) => {
      try { localStorage.setItem('study-forge-agreed', JSON.stringify({ version })); } catch { /* private window */ }
    }, AGREEMENT_VERSION);
  }
  if (theme) {
    await page.addInitScript((value) => {
      try { localStorage.setItem('study-forge-theme', value); } catch { /* private window */ }
    }, theme);
  }
  return page;
};

before(async () => {
  server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { cwd: path.join(__dirname, '..'), stdio: 'ignore', detached: true });
  for (let attempt = 0; attempt < 100; attempt++) {
    try { await fetch(URL_BASE); break; } catch { await new Promise((resolve) => setTimeout(resolve, 150)); }
  }
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  try { process.kill(-server.pid); } catch { /* already stopped */ }
});

test('no way in carries the student dashboard with it', async () => {
  const page = await open({ width: 1280, height: 900 });
  for (const route of WAYS_IN) {
    await page.goto(`${URL_BASE}#${route}`);
    await page.locator('.auth-card').waitFor();
    const named = await page.locator('nav').evaluateAll((navs) => navs.map((nav) => nav.getAttribute('aria-label')));
    // The tabs are the only navigation that belongs here.
    assert.deepEqual(named.filter((name) => name !== 'Log in or sign up'), [], `${route} still renders dashboard navigation`);
    for (const section of ['Today', 'Courses', 'Library', 'Planner', 'Calendar', 'Review', 'Flashcards', 'Practice']) {
      assert.equal(await page.getByRole('link', { name: section, exact: true }).count(), 0, `${route} still links to ${section}`);
    }
    // The bars and floating controls the dashboard owns.
    for (const owned of ['.nav', '.topbar', '.recording-bar', '.save-panel', '.shell']) {
      assert.equal(await page.locator(owned).count(), 0, `${route} still renders ${owned}`);
    }
    assert.equal(await page.locator('.auth-brand').count(), 1, `${route} is missing the Study Forge branding`);
  }
  await page.close();
});

test('an account is still optional, so the page says how to leave without one', async () => {
  const page = await open({ width: 1280, height: 900 });
  await page.goto(`${URL_BASE}#/login`);
  await page.getByRole('link', { name: 'Back to Study Forge' }).click();
  // Back on the dashboard, with everything the entrance left behind.
  await tools(page, 'Plan').getByRole('link', { name: 'Today', exact: true }).waitFor();
  await page.getByRole('navigation', { name: 'Account' }).waitFor();
  await page.close();
});

test('a new visitor can leave the terms gate without accepting anything', async () => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    await page.goto(URL_BASE);
    await page.getByRole('button', { name: 'Start using it', exact: true }).click();
    await page.getByTestId('agreement').waitFor();
    await page.getByRole('link', { name: 'Back to Study Forge', exact: true }).click();
    await page.getByRole('button', { name: 'Start using it', exact: true }).waitFor();
    assert.equal(await page.getByTestId('agreement').count(), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem('study-forge-agreed')), null);
    await page.getByRole('button', { name: 'Start using it', exact: true }).click();
    await page.getByTestId('agreement').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Continue', exact: true }).isDisabled(), true);
  } finally { await context.close(); }
});

test('the one way in from the app opens the entrance', async () => {
  const page = await open({ width: 1280, height: 900 });
  await page.goto(URL_BASE);
  await page.getByRole('navigation', { name: 'Account' }).getByRole('link', { name: 'Log In / Sign Up' }).click();
  await page.locator('.auth-card').waitFor();
  assert.equal(new URL(page.url()).hash, '#/auth');
  assert.equal(await page.getByRole('navigation', { name: 'Main' }).count(), 0);
  await page.close();
});

test('both tabs are reachable, and each one keeps every way to sign in', async () => {
  const page = await open({ width: 1280, height: 900 });
  await page.goto(`${URL_BASE}#/auth`);
  for (const [tab, heading] of [['Sign Up', 'Create your account'], ['Log In', 'Sign in']]) {
    await page.getByRole('navigation', { name: 'Log in or sign up' }).getByRole('link', { name: tab }).click();
    await page.getByRole('heading', { name: heading, exact: true }).waitFor();
    await page.getByRole('button', { name: 'Continue with Google' }).waitFor();
    await page.getByRole('button', { name: 'Continue with Microsoft' }).waitFor();
    await page.getByLabel('Email', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Continue with Yahoo' }).waitFor();
  }
  // Recovery is reachable without typing an address by hand.
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await page.getByRole('heading', { name: 'Reset your password' }).waitFor();
  await page.close();
});

test('a phone gets the whole screen: no bottom bar, no sideways scroll, big targets', async () => {
  const page = await open({ width: 390, height: 844 });
  await page.goto(`${URL_BASE}#/login`);
  await page.locator('.auth-card').waitFor();
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  assert.equal(sideways, false, 'the entrance scrolls sideways on a phone');
  // The branding is near the top rather than centred down the screen.
  const brand = await page.locator('.auth-brand').boundingBox();
  assert.ok(brand.y < 120, `branding sits ${Math.round(brand.y)}px down instead of near the top`);
  for (const name of ['Continue with Google', 'Continue with Microsoft', 'Sign in']) {
    const box = await page.getByRole('button', { name, exact: true }).boundingBox();
    assert.ok(box.height >= 44, `${name} is only ${Math.round(box.height)}px tall`);
  }
  await page.close();
});

test('the entrance is readable in both themes', async () => {
  const { contrastRatio } = await import('../src/data/statusRules.ts');
  for (const theme of ['light', 'dark']) {
    const page = await open({ width: 1280, height: 900 }, theme);
    await page.goto(`${URL_BASE}#/login`);
    await page.locator('.auth-card').waitFor();
    await page.waitForFunction((want) => document.documentElement.getAttribute('data-theme') === want, theme);
    const shades = await page.evaluate(() => {
      const card = getComputedStyle(document.querySelector('.forge-account-form')).backgroundColor;
      const read = (selector) => getComputedStyle(document.querySelector(selector)).color;
      return { card, heading: read('.auth-card h1'), brand: read('.auth-brand'), page: getComputedStyle(document.querySelector('.auth-shell')).backgroundColor };
    });
    assert.ok(contrastRatio(shades.heading, shades.card) >= 4.5, `${theme}: heading is ${contrastRatio(shades.heading, shades.card).toFixed(2)}:1 on the card`);
    assert.ok(contrastRatio(shades.brand, shades.page) >= 4.5, `${theme}: branding is ${contrastRatio(shades.brand, shades.page).toFixed(2)}:1 on the page`);
    await page.close();
  }
});

test('no uncaught errors happened during the whole run', () => {
  assert.deepEqual(pageErrors, []);
});


/* ---- The third experience: the public welcome page. ---- */

/** Opens both documents, ticks both boxes, and continues. */
async function agree(page) {
  await page.getByTestId('agreement').waitFor();
  for (const doc of ['terms', 'privacy']) {
    await page.getByTestId(`open-${doc}`).click();
    await page.getByTestId(`read-${doc}`).getByRole('button', { name: 'Done reading' }).click();
  }
  await page.getByLabel('I have read and agree to the Terms of Use').check();
  await page.getByLabel('I have read and agree to the Privacy Policy').check();
  await page.getByRole('button', { name: 'Continue' }).click();
}

test('nobody uses Study Forge until they open and agree to the Terms of Use and Privacy Policy', async () => {
  const page = await open({ width: 1280, height: 900 }, null, false, false);
  for (const route of ['/', '/notes', '/settings', '/login']) {
    await page.goto(`${URL_BASE}#${route}`);
    await page.getByTestId('agreement').waitFor();
    assert.equal(await page.getByRole('navigation', { name: 'Main' }).count(), 0, `${route} is usable without agreeing`);
    assert.equal(await page.getByRole('button', { name: /^Continue with/ }).count(), 0, `${route}: signing in is possible without agreeing`);
  }
  // Agreeing then carries on to wherever they were going.
  await page.goto(`${URL_BASE}#/notes`);
  const terms = page.getByLabel('I have read and agree to the Terms of Use');
  const privacy = page.getByLabel('I have read and agree to the Privacy Policy');
  const go = page.getByRole('button', { name: 'Continue' });
  assert.equal(await terms.isDisabled(), true, 'the Terms box is locked until the Terms are opened');
  assert.equal(await privacy.isDisabled(), true, 'the Privacy box is locked until the policy is opened');
  assert.equal(await go.isDisabled(), true);
  await page.getByTestId('open-terms').click();
  const reader = page.getByTestId('read-terms');
  await reader.getByRole('heading', { name: 'Use it honestly' }).waitFor();
  assert.match(await reader.innerText(), /not responsible for how anyone uses it, including any use that breaks an academic-integrity, exam or school rule, such as cheating/);
  await page.keyboard.press('Escape');
  assert.equal(await terms.isDisabled(), false, 'opening the Terms unlocks its box');
  await terms.check();
  assert.equal(await go.isDisabled(), true, 'both are needed');
  assert.equal(await privacy.isDisabled(), true);
  await page.getByTestId('open-privacy').click();
  await page.getByTestId('read-privacy').getByRole('heading', { name: 'Cookies and storage in your browser' }).waitFor();
  await page.getByTestId('read-privacy').getByRole('button', { name: 'Done reading' }).click();
  await privacy.check();
  await go.click();
  await page.getByRole('navigation', { name: 'Main' }).waitFor();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('study-forge-agreed')));
  assert.equal(saved.version, AGREEMENT_VERSION);
  assert.ok(saved.at, 'when they agreed is kept');
  await page.reload();
  await page.getByRole('navigation', { name: 'Main' }).waitFor();
  assert.equal(await page.getByTestId('agreement').count(), 0, 'it is asked once per device');
  // A new version of the documents asks again.
  await page.evaluate(() => localStorage.setItem('study-forge-agreed', JSON.stringify({ version: 'older' })));
  await page.reload();
  await page.getByTestId('agreement').waitFor();
  await page.close();
});

test('the documents can be read on their own, and the agreement fits a phone', async () => {
  const page = await open({ width: 390, height: 844 }, 'dark', false, false);
  await page.goto(`${URL_BASE}#/terms`);
  await page.getByRole('heading', { name: 'Terms of Use', level: 1 }).waitFor();
  await page.goto(`${URL_BASE}#/privacy`);
  await page.getByRole('heading', { name: 'Privacy Policy', level: 1 }).waitFor();
  await page.goto(URL_BASE + '#/notes');
  await page.getByTestId('agreement').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, 'no sideways scroll');
  await page.getByTestId('open-terms').click();
  const box = await page.getByTestId('read-terms').boundingBox();
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844, 'the document window fits the phone');
  await page.getByTestId('read-terms').getByRole('button', { name: 'Done reading' }).click();
  for (const label of ['I have read and agree to the Terms of Use']) {
    const check = await page.getByLabel(label).locator('xpath=..').boundingBox();
    assert.ok(check.height >= 44, 'the tick box line is easy to tap');
  }
  await page.screenshot({ path: path.join(__dirname, '..', 'test-output', 'agreement-phone-dark.png') });
  await page.close();
});

test('a brand-new visitor is met by the welcome page, with no dashboard around it', async () => {
  const page = await open({ width: 1280, height: 900 }, null, true);
  await page.goto(URL_BASE);
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.locator('.home').waitFor();
  // None of the student dashboard, and none of the sign-in page either.
  assert.equal(await page.getByRole('navigation', { name: 'Main' }).count(), 0);
  assert.equal(await page.getByRole('navigation', { name: 'Account' }).count(), 0);
  assert.equal(await page.locator('.shell, .nav, .topbar, .recording-bar').count(), 0);
  // It says how to get in, both ways.
  await page.getByRole('button', { name: 'Start using it' }).first().waitFor();
  await page.getByRole('link', { name: 'Log In / Sign Up' }).first().waitFor();
  await page.close();
});

test('choosing to start goes to the dashboard, and the welcome page stops taking its place', async () => {
  const page = await open({ width: 1280, height: 900 }, null, true);
  await page.goto(URL_BASE);
  await page.getByRole('button', { name: 'Start using it' }).first().click();
  await agree(page);
  // Straight into their own work, with the dashboard back.
  await tools(page, 'Plan').getByRole('link', { name: 'Today', exact: true }).waitFor();
  // And it does not come back in front of them next time.
  await page.goto(URL_BASE);
  await page.getByRole('navigation', { name: 'Main' }).waitFor();
  assert.equal(await page.locator('.home').count(), 0);
  // It is still there on purpose for anyone who wants to read it.
  await page.goto(`${URL_BASE}#/welcome`);
  await page.locator('.home').waitFor();
  await page.close();
});

test('a first-time phone visitor can write before adding a course, with no form or consent shortcuts', async () => {
  const page = await open({ width: 320, height: 650 }, null, true);
  try {
    await page.goto(URL_BASE);
    const start = page.getByRole('button', { name: 'Start using it', exact: true });
    await start.waitFor();
    assert.equal(await start.count(), 1);
    await start.click();
    const terms = page.getByLabel('I have read and agree to the Terms of Use');
    const privacy = page.getByLabel('I have read and agree to the Privacy Policy');
    assert.equal(await terms.isDisabled(), true);
    assert.equal(await privacy.isDisabled(), true);
    await page.getByTestId('open-terms').click();
    await page.getByTestId('read-terms').getByRole('button', { name: 'Done reading' }).click();
    await page.waitForFunction(() => document.activeElement?.id === 'agree-terms');
    assert.equal(await terms.isChecked(), false);
    await terms.check();
    await page.getByRole('status').getByText(/1 of 2 accepted/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Continue', exact: true }).isDisabled(), true);
    await page.getByTestId('open-privacy').click();
    await page.getByTestId('read-privacy').getByRole('button', { name: 'Done reading' }).click();
    await privacy.check();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('heading', { name: 'Start with one course' }).waitFor();
    assert.equal(await page.getByLabel('Course name').isVisible(), true);
    assert.equal(await page.getByLabel('Course code (optional)').isVisible(), false);
    await page.getByText('Optional details', { exact: true }).click();
    assert.equal(await page.getByLabel('Course code (optional)').isVisible(), true);
    await page.getByRole('button', { name: 'Write a note first' }).click();
    await page.getByLabel('Your note').fill('My first note needs no course.');
    await page.getByTestId('note-done').click();
    await page.getByRole('heading', { name: /^Today/, level: 1 }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  } finally {
    await page.close();
  }
});

test('a student who already has work never sees it, account or no account', async () => {
  const page = await open({ width: 1280, height: 900 }, null, true, true);
  await page.goto(`${URL_BASE}#/courses`);
  await revealCourseForm(page);
  await page.getByLabel('Course name').fill('Biology');
  await page.getByRole('button', { name: 'Create course' }).click();
  await page.getByRole('heading', { name: 'Biology', level: 1 }).waitFor();
  // Clear the "already been here" mark: having work is enough on its own.
  await page.evaluate(() => { try { localStorage.removeItem('study-forge-seen-welcome'); } catch { /* ignore */ } });
  await page.goto(URL_BASE);
  await page.getByRole('navigation', { name: 'Main' }).waitFor();
  assert.equal(await page.locator('.home').count(), 0, 'a sales page replaced their own dashboard');
  await page.close();
});

test('the welcome page fits a phone and reads in both themes', async () => {
  const { contrastRatio } = await import('../src/data/statusRules.ts');
  const phone = await open({ width: 390, height: 844 }, null, true);
  await phone.goto(URL_BASE);
  await phone.locator('.home').waitFor();
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, 'the welcome page scrolls sideways on a phone');
  for (const name of ['Start using it']) {
    const box = await phone.getByRole('button', { name, exact: true }).first().boundingBox();
    assert.ok(box.height >= 44, `${name} is only ${Math.round(box.height)}px tall`);
  }
  await phone.close();
  for (const theme of ['light', 'dark']) {
    const page = await open({ width: 1280, height: 900 }, theme, true);
    await page.goto(URL_BASE);
    await page.locator('.home').waitFor();
    await page.waitForFunction((want) => document.documentElement.getAttribute('data-theme') === want, theme);
    const shades = await page.evaluate(() => ({
      ground: getComputedStyle(document.querySelector('.home')).backgroundColor,
      heading: getComputedStyle(document.querySelector('.home-hero h1')).color,
      lead: getComputedStyle(document.querySelector('.home-lead')).color,
    }));
    assert.ok(contrastRatio(shades.heading, shades.ground) >= 4.5, `${theme}: the headline is ${contrastRatio(shades.heading, shades.ground).toFixed(2)}:1`);
    assert.ok(contrastRatio(shades.lead, shades.ground) >= 4.5, `${theme}: the opening line is ${contrastRatio(shades.lead, shades.ground).toFixed(2)}:1`);
    await page.close();
  }
});

test('the refreshed account layout layers a clear phone entrance and preserves keyboard controls', async () => {
  for (const [width, height, theme] of [[320, 700, 'dark'], [390, 844, 'light'], [850, 900, 'light'], [1280, 900, 'dark']]) {
    const page = await open({ width, height }, theme);
    await page.goto(`${URL_BASE}#/login`);
    await page.getByRole('button', { name: 'Continue with Yahoo' }).waitFor();
    const tab = page.getByRole('link', { name: 'Log In', exact: true });
    assert.equal(await tab.getAttribute('aria-current'), 'page');
    await tab.focus();
    await page.keyboard.press('Tab');
    assert.equal(await page.getByRole('link', { name: 'Sign Up', exact: true }).evaluate(node => node === document.activeElement), true);
    const password = page.getByLabel('Password', { exact: true });
    assert.equal(await password.getAttribute('autocomplete'), 'current-password');
    await page.getByRole('checkbox', { name: 'Show password' }).check();
    assert.equal(await password.getAttribute('type'), 'text');
    await page.getByRole('checkbox', { name: 'Show password' }).uncheck();
    assert.equal(await password.getAttribute('type'), 'password');
    const measurements = await page.evaluate(() => {
      const intro = document.querySelector('.forge-account-intro').getBoundingClientRect();
      const form = document.querySelector('.forge-account-form').getBoundingClientRect();
      return { stacked: form.y >= intro.bottom, panelGap: form.y - intro.bottom, panelTop: Math.abs(form.y - intro.y), overflow: document.querySelector('.auth-box').scrollWidth > window.innerWidth, providerHeight: document.querySelector('.forge-provider').getBoundingClientRect().height };
    });
    assert.equal(measurements.stacked, width <= 690);
    assert.ok(width <= 690 ? measurements.panelGap <= 22 : measurements.panelTop <= 1);
    assert.equal(measurements.overflow, false);
    assert.ok(measurements.providerHeight >= 44);
    await page.close();
  }
});
