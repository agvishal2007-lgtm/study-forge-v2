const { revealCourseForm } = require('./workspace-navigation.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

test('print schedule uses current named blocks, classes and rotation times without printing the editor', async () => {
  const port = process.env.SF_TIMETABLE_PRINT_PORT || '4651';
  const base = `http://localhost:${port}/`;
  const dist = process.env.SF_TIMETABLE_PRINT_DIST || 'dist';
  const server = spawn('npx', ['vite', 'preview', '--port', port, '--outDir', dist, '--strictPort'], { detached: true, stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 100; i++) {
      try { if ((await fetch(base)).ok) break; } catch { /* starting */ }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
    await returningStudent(page);
    await page.addInitScript(() => {
      localStorage.setItem('study-forge-clock', '24');
      window.__schedulePrints = 0;
      window.print = () => { window.__schedulePrints += 1; };
    });
    await page.goto(base + '#/courses');
    await revealCourseForm(page);
    await page.getByLabel('Course name').fill('Biology');
    await page.getByRole('button', { name: 'Create course' }).click();
    await page.getByRole('heading', { name: 'Biology', exact: true }).waitFor();
    await page.goto(base + '#/settings/school');
    await page.getByTestId('school-level').selectOption('high');
  await page.getByTestId('block-on').check();
    await page.goto(base + '#/calendar/my-schedule');
    await page.getByTestId('block-length').selectOption('2');
    await page.goto(base + '#/courses/schedule');
    await page.getByRole('heading', { name: 'My Schedule', exact: true }).waitFor();
    assert.ok(page.url().endsWith('#/calendar/my-schedule'), 'old link redirects to the Calendar home');
    assert.equal(await page.getByRole('button', { name: 'Print schedule' }).count(), 0);
    await page.getByTestId('setup-blocks').fill('2');
    await page.getByRole('button', { name: 'Start my schedule' }).click();
    await page.getByTestId('period-name-0').fill('Lab block');
    await page.getByTestId('period-name-1').fill('Lunch');
    const grid = page.getByTestId('timetable');
    await grid.locator('tbody select').first().selectOption({ label: 'Biology' });
    await page.getByTestId('start-0').fill('08:05');
    await page.getByTestId('end-0').fill('09:15');
    await page.getByTestId('same-times').uncheck();
    const dayTwoStart = page.getByLabel(/^Lab block on .+ starts at$/).nth(1);
    const dayTwoEnd = page.getByLabel(/^Lab block on .+ ends at$/).nth(1);
    await dayTwoStart.fill('10:25');
    await dayTwoEnd.fill('11:15');
    const print = page.getByTestId('schedule-print');
    assert.equal(await print.isVisible(), false);
    assert.equal(await page.evaluate(() => window.__schedulePrints), 0, 'opening My Schedule never starts printing');
    await page.getByRole('button', { name: 'Print schedule' }).click();
    assert.equal(await page.evaluate(() => window.__schedulePrints), 1);
    await page.emulateMedia({ media: 'print' });
    assert.equal(await print.isVisible(), true);
    assert.equal(await grid.isVisible(), false);
    assert.equal(await page.getByRole('navigation', { name: 'Main', exact: true }).count(), 0);
    assert.equal(await print.locator('table').count(), 2);
    const firstDay = print.locator('table').first();
    const secondDay = print.locator('table').last();
    assert.match(await firstDay.innerText(), /Lab block\s+08:05 – 09:15\s+Biology/);
    assert.match(await secondDay.innerText(), /Lab block\s+10:25 – 11:15\s+—/);
    assert.match(await firstDay.innerText(), /Lunch\s+—\s+—/);
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(255, 255, 255)');
    assert.ok((await page.pdf()).subarray(0, 4).equals(Buffer.from('%PDF')));
  } finally {
    await browser?.close();
    if (server.pid) try { process.kill(-server.pid); } catch { /* already stopped */ }
  }
});
