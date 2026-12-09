const { revealCourseForm } = require('./workspace-navigation.cjs');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const root = path.join(__dirname, '..');
const port = '4497';
const url = `http://127.0.0.1:${port}/`;
let server;
let browser;

before(async () => {
  const out = process.env.STUDY_FORGE_TEST_DIST;
  server = spawn(process.execPath, [
    'node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', port, '--strictPort',
    ...(out ? ['--outDir', out] : []),
  ], { cwd: root, stdio: 'ignore' });
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { if ((await fetch(url)).ok) { ready = true; break; } } catch { /* wait for preview */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(ready, 'preview started');
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH || undefined });
});

after(async () => {
  await browser?.close();
  server?.kill();
});

test('assignment directions are staged, attached to the current class, and not duplicated or interpreted', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  try {
    await returningStudent(context);
    const page = await context.newPage();
    await page.goto(url + '#/courses');
    await revealCourseForm(page);
    await page.getByLabel('Course name').fill('Biology');
    await page.getByRole('button', { name: 'Create course', exact: true }).click();
    await page.getByRole('heading', { name: 'Biology', level: 1 }).waitFor();
    const courseUrl = page.url();
    const courseId = courseUrl.split('/').pop();
    await page.goto(url + '#/planner/new?course=' + courseId);
    await page.getByLabel('Name', { exact: true }).fill('Lab report');
    await page.getByLabel('Due date', { exact: true }).fill('2027-02-18');
    await page.getByLabel('Details (optional)').fill('Keep the teacher’s original directions.');
    await page.getByRole('button', { name: 'Save item' }).click();
    await page.getByRole('link', { name: 'Lab report', exact: true }).click();
    const section = page.getByTestId('assignment-directions-files');
    const linked = page.getByTestId('linked-files');
    const picker = section.getByTestId('assignment-directions-picker');
    const original = path.join(__dirname, 'fixtures', 'matrix', 'photo.png');
    await picker.setInputFiles(original);
    await section.getByRole('list', { name: 'Files to attach' }).getByText('photo.png').waitFor();
    assert.equal(await linked.getByRole('link', { name: 'photo.png' }).count(), 0);
    await section.getByRole('button', { name: 'Clear selection' }).click();
    assert.equal(await linked.getByRole('link', { name: 'photo.png' }).count(), 0);
    await picker.setInputFiles(original);
    await section.getByRole('button', { name: 'Attach selected files' }).click();
    await section.getByRole('status').getByText(/1 file attached/).waitFor();
    await linked.getByRole('link', { name: 'photo.png', exact: true }).waitFor();

    await picker.setInputFiles(original);
    await section.getByRole('button', { name: 'Attach selected files' }).click();
    await section.getByRole('status').getByText(/1 file was already attached/).waitFor();
    assert.equal(await linked.getByRole('link', { name: 'photo.png' }).count(), 1);

    await page.reload();
    await linked.getByRole('link', { name: 'photo.png' }).waitFor();
    assert.equal(await page.getByLabel('Name', { exact: true }).inputValue(), 'Lab report');
    assert.equal(await page.getByLabel('Due date', { exact: true }).inputValue(), '2027-02-18');
    assert.equal(await page.getByLabel('Details (optional)').inputValue(), 'Keep the teacher’s original directions.');
    await page.goto(courseUrl);
    await page.getByRole('link', { name: 'photo.png', exact: true }).waitFor();
  } finally {
    await context.close();
  }
});
