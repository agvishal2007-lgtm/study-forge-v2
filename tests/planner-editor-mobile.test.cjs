const { revealCourseForm } = require('./workspace-navigation.cjs');
// Tests the built site, optionally with an isolated Vite output directory.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const base = 'http://localhost:4296/';

test('planner editor has a visible save and keeps the assignment draft at 320–390px', async () => {
  const server = spawn('npx', ['vite', 'preview', '--port', '4296', '--strictPort',
    ...(process.env.SF_EDITOR_DIST ? ['--outDir', process.env.SF_EDITOR_DIST] : [])],
  { stdio: 'ignore', detached: true });
  let browser;
  try {
    for (let i = 0; i < 100; i++) {
      try { if ((await fetch(base)).ok) break; } catch { /* waiting for Vite */ }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    browser = await chromium.launch({ executablePath: process.env.SF_CHROMIUM });
    const context = await browser.newContext({ viewport: { width: 320, height: 710 }, serviceWorkers: 'block', isMobile: true, hasTouch: true });
    await returningStudent(context);
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '#/courses');
    await revealCourseForm(page);
    await page.getByLabel('Course name').fill('Environmental lab');
    await page.getByRole('button', { name: 'Create course' }).click();
    await page.getByRole('heading', { name: 'Environmental lab', exact: true }).waitFor();

    const assignments = page.getByRole('region', { name: 'Assignments', exact: true });
    await assignments.getByRole('link', { name: 'Add assignment', exact: true }).click();
    await page.getByRole('heading', { name: 'Add assignment', exact: true }).waitFor();
    const name = page.getByRole('region', { name: 'Basics' }).getByLabel('Name', { exact: true });
    const save = page.getByRole('button', { name: 'Save item', exact: true });
    assert.equal(await name.getAttribute('aria-required'), 'true');
    const b = await save.boundingBox();
    assert.ok(b && b.y >= 0 && b.y + b.height <= 710, 'Save is visible without scrolling the new editor');
    assert.ok(b.height >= 44, 'Save has a 44px touch target');
    const due = page.getByLabel('Due date', { exact: true });
    assert.equal(await save.evaluate(el => getComputedStyle(el.closest('.planner-editor-actions')).position), 'static');
    const when = await due.boundingBox();
    assert.ok(b.y + b.height + 10 <= when.y, 'Save never covers the date input');


    await save.click();
    const feedback = page.getByTestId('planner-problems');
    await feedback.getByText('Enter a name.').waitFor();
    assert.equal(await feedback.evaluate(el => el === document.activeElement), true);

    await name.fill('Field results');
    const details = page.getByRole('region', { name: 'Instructions and links' });
    await details.getByLabel('Details (optional)').fill('Bring both observations.');
    const workUrl = 'https://docs.google.com/document/d/FieldResults123/edit';
    await details.getByLabel('Google work link (optional)').fill(workUrl);
    await page.getByText('Unsaved changes', { exact: true }).waitFor();
    await page.getByRole('link', { name: 'Back to Environmental lab' }).click();
    const discard = page.getByRole('dialog', { name: 'Discard unsaved changes?' });
    await discard.waitFor();
    await discard.getByRole('button', { name: 'Cancel' }).press('Enter');
    assert.equal(await name.inputValue(), 'Field results');
    assert.equal(await details.getByLabel('Details (optional)').inputValue(), 'Bring both observations.');

    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 710 });
      assert.equal(await page.evaluate(() => {
        const main = document.querySelector('main');
        return main.scrollWidth <= main.clientWidth && document.documentElement.scrollWidth <= innerWidth;
      }), true, `No horizontal overflow at ${width}px`);
    }

    // Saving goes back to the course it was started from; opening it there shows the rest.
    await save.click();
    await page.getByRole('heading', { name: 'Environmental lab', exact: true }).waitFor();
    await page.getByRole('link', { name: 'Field results' }).first().click();
    const attachments = page.getByRole('region', { name: 'Assignment files and steps' });
    await attachments.getByTestId('assignment-directions-files').waitFor();
    await attachments.getByTestId('assignment-rubrics').waitFor();
    await attachments.getByTestId('linked-files').waitFor();
    await page.reload();
    assert.equal(await details.getByRole('link', { name: 'Open linked Google Doc' }).getAttribute('href'), workUrl);
    assert.equal(await name.inputValue(), 'Field results');
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    if (server.pid) process.kill(-server.pid, 'SIGTERM');
  }
});
