const { revealCourseForm } = require('./workspace-navigation.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const port = process.env.NOTE_TEMPLATE_TEST_PORT ?? '4391';
const base = `http://localhost:${port}/`;

test('note templates are responsive, editable, course-scoped and do not save until used', async () => {
  const args = ['vite', 'preview', '--port', port, '--strictPort'];
  if (process.env.NOTE_TEMPLATE_TEST_DIST) args.push('--outDir', process.env.NOTE_TEMPLATE_TEST_DIST);
  const server = spawn('npx', args, { stdio: 'ignore', detached: true });
  let browser;
  try {
    for (let i = 0; i < 100; i++) {
      try { if ((await fetch(base)).ok) break; } catch { /* starting */ }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    browser = await chromium.launch(process.env.NOTE_TEMPLATE_TEST_CHROMIUM ? { executablePath: process.env.NOTE_TEMPLATE_TEST_CHROMIUM } : {});
    const context = await browser.newContext({ viewport: { width: 320, height: 720 }, serviceWorkers: 'block' });
    await returningStudent(context);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(8000);

    await page.goto(base + '#/notes');
    const trigger = page.getByRole('button', { name: 'Note templates' });
    const dialog = page.getByRole('dialog', { name: 'Choose a note template' });
    await trigger.click();
    await dialog.waitFor();
    for (const name of ['Blank note', 'Quick lecture', 'Cornell notes', 'Worked examples', 'Reading and evidence', 'Lab observations', 'Discussion prep', 'Connections and contrasts']) {
      await dialog.getByRole('button', { name, exact: true }).waitFor();
    }
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().width < innerWidth));
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.ok(await trigger.evaluate(el => el === document.activeElement));

    await trigger.click();
    await dialog.getByRole('button', { name: 'Cornell notes', exact: true }).click();
    const body = page.getByLabel('Your note');
    await body.waitFor();
    assert.match(await body.inputValue(), /^## Notes\n[\s\S]*## Recall cues and questions/);
    assert.equal(await page.locator('.filing select').first().inputValue(), '');
    await page.waitForTimeout(700);
    await page.getByTestId('save-status').getByText('Not saved yet. Saves as you type.').waitFor();
    await page.getByTestId('note-cancel').click();
    await page.getByText('No notes yet', { exact: false }).waitFor();

    await page.setViewportSize({ width: 1280, height: 850 });
    await page.goto(base + '#/courses');
    await revealCourseForm(page);
    await page.getByLabel('Course name').fill('Synthetic course');
    await page.getByRole('button', { name: 'Create course' }).click();
    if (!(await page.getByRole('heading', { name: 'Synthetic course', exact: true }).isVisible())) {
      const courseLink = page.getByRole('link', { name: 'Synthetic course', exact: true });
      if (await courseLink.isVisible()) await courseLink.click();
    }
    await page.getByRole('heading', { name: 'Synthetic course', exact: true }).waitFor();
    const courseId = /\/courses\/([^/?#]+)/.exec(page.url())[1];
    await trigger.click();
    await dialog.getByRole('button', { name: 'Blank note', exact: true }).click();
    await body.waitFor();
    assert.equal(await body.inputValue(), '');
    await page.getByTestId('note-cancel').click();
    await trigger.click();
    await dialog.getByRole('button', { name: 'Lab observations', exact: true }).click();
    await body.waitFor();
    await page.locator('.filing select').first().getByRole('option', { name: 'Synthetic course' }).waitFor({ state: 'attached' });
    assert.equal(await page.locator('.filing select').first().inputValue(), courseId);
    const original = await body.inputValue();
    assert.match(original, /## Observations and measurements/);
    const customBody = original.replace('Method and materials', 'Materials and procedure') + 'Synthetic observation.';
    await body.fill(customBody);
    await page.getByLabel('Title', { exact: true }).fill('Synthetic experiment');
    await page.getByTestId('save-status').getByText('Saved', { exact: true }).waitFor();
    await page.reload();
    await body.waitFor();
    assert.equal(await body.inputValue(), customBody);
    assert.equal(await page.getByLabel('Title', { exact: true }).inputValue(), 'Synthetic experiment');
    const savedPath = page.url().replace(/\?.*$/, '');
    await page.getByTestId('note-done').click();
    await page.getByRole('link', { name: 'Synthetic experiment', exact: true }).waitFor();
    await page.goto(base + '#/notes');
    await page.getByRole('link', { name: 'Synthetic experiment', exact: true }).waitFor();
    assert.equal(await page.locator('.files li').count(), 1);

    await context.addInitScript(() => { delete window.showSaveFilePicker; });
    await page.reload();
    await page.goto(base + '#/settings/all');
    const [backup] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Create backup' }).click(),
    ]);
    const restoredContext = await browser.newContext({ serviceWorkers: 'block' });
    await returningStudent(restoredContext);
    const restored = await restoredContext.newPage();
    restored.setDefaultTimeout(8000);
    await restored.goto(base + '#/settings/all');
    await restored.getByTestId('restore-input').setInputFiles({
      name: 'study-forge-backup.zip', mimeType: 'application/zip', buffer: readFileSync(await backup.path()),
    });
    await restored.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click();
    await restored.getByTestId('restore-report').waitFor();
    await restored.goto(savedPath);
    assert.equal(await restored.getByLabel('Your note').inputValue(), customBody);
    const restoredCourse = restored.locator('.filing select').first();
    await restoredCourse.getByRole('option', { name: 'Synthetic course' }).waitFor({ state: 'attached' });
    assert.equal(await restoredCourse.inputValue(), courseId);
    await restoredContext.close();

    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(base + '#/courses/' + courseId);
    await trigger.click();
    await dialog.getByRole('button', { name: 'Quick lecture', exact: true }).click();
    const title = page.getByRole('textbox', { name: 'Title', exact: true });
    const useSuggestion = page.getByRole('button', { name: 'Use suggested title' });
    assert.equal(await title.inputValue(), 'Lecture 1');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.waitForTimeout(700);
    await page.getByTestId('note-cancel').click();
    await trigger.click();
    await dialog.getByRole('button', { name: 'Quick lecture', exact: true }).click();
    assert.equal(await title.inputValue(), 'Lecture 1');
    await body.fill('## Main ideas\n\nRenewable energy storage reduces peak-load strain.');
    await page.getByTestId('save-status').getByText('Saved', { exact: true }).waitFor();
    assert.equal(await title.inputValue(), 'Lecture 1');
    assert.equal(await useSuggestion.count(), 0);
    await page.getByTestId('note-done').click();

    await trigger.click();
    await dialog.getByRole('button', { name: 'Quick lecture', exact: true }).click();
    assert.equal(await title.inputValue(), 'Lecture 2');
    await title.fill('My own title');
    await page.getByTestId('save-status').getByText('Saved', { exact: true }).waitFor();
    assert.equal(await title.inputValue(), 'My own title');
    await page.getByTestId('note-done').click();

    await page.getByLabel('New topic').fill('Energy systems');
    await page.getByRole('button', { name: 'Add topic' }).click();
    await page.getByRole('button', { name: 'New note for this topic' }).click();
    assert.equal(await title.inputValue(), 'Energy systems');
    await page.getByTestId('note-cancel').click();

    await page.goto(base + '#/notes');
    await page.getByRole('button', { name: 'New note', exact: true }).click();
    await page.waitForURL(/\/notes\/[0-9a-f-]+$/u);
    await body.waitFor();
    await body.click();
    await page.keyboard.insertText('## Main ideas\n\n## Questions to revisit');
    await page.getByTestId('save-status').getByText('Saved', { exact: true }).waitFor();
    assert.equal(await useSuggestion.count(), 0);
    await body.fill('## Main ideas\n\nRenewable energy storage reduces peak-load strain.');
    await page.locator('.note-title-suggestion').getByText('Renewable energy storage reduces peak-load strain', { exact: false }).waitFor();
    assert.equal(await title.inputValue(), '');
    await useSuggestion.click();
    await page.getByTestId('save-status').getByText('Saved', { exact: true }).waitFor();
    assert.ok(await title.evaluate(el => el === document.activeElement));
    assert.equal(await title.inputValue(), 'Renewable energy storage reduces peak-load strain');
    assert.equal(await useSuggestion.count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    if (server.pid) process.kill(-server.pid, 'SIGTERM');
  }
});
