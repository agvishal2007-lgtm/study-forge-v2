const assert = require('node:assert/strict');
const { test } = require('node:test');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

test('the empty Planner describes the chosen filters and offers a way back', async (t) => {
  const port = process.env.SF_PLANNER_EMPTY_PORT || '4694';
  const base = 'http://localhost:' + port + '/';
  const server = spawn('npx', ['--no-install', 'vite', 'preview', '--port', port, '--strictPort', ...(process.env.SF_PLANNER_EMPTY_DIST ? ['--outDir', process.env.SF_PLANNER_EMPTY_DIST] : [])], { stdio: 'ignore', detached: true });
  t.after(() => { try { process.kill(-server.pid, 'SIGTERM'); } catch {} });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(base)).ok) break; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 320, height: 760 }, serviceWorkers: 'block' });
  await returningStudent(context);
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(base + '#/planner');
  await page.getByRole('button', { name: 'Add item', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill('Call the library');
  await page.getByRole('button', { name: 'Save item', exact: true }).click();
  await page.getByRole('link', { name: 'Call the library', exact: true }).waitFor();
  // On a phone the filters fold away until asked for.
  await page.getByRole('button', { name: 'Filter and sort', exact: true }).click();
  await page.getByTestId('kind-filter').selectOption('course');
  const empty = page.getByTestId('planner-none');
  await empty.waitFor();
  assert.equal(await empty.innerText(), 'No items match these filters.');
  await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
  await page.getByRole('link', { name: 'Call the library', exact: true }).waitFor();
  await page.getByTestId('show-filter').selectOption('done');
  await empty.waitFor();
  assert.equal(await empty.innerText(), 'Nothing is ticked off yet.');
  assert.equal(await page.getByTestId('show-filter').inputValue(), 'done');
});
