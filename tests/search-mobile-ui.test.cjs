const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const port = Number(process.env.SEARCH_MOBILE_PORT || 4595);
const url = `http://localhost:${port}/`;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'study-forge-search-phone-'));
let server, browser, page;
const errors = [];
before(async () => {
  const dir = process.env.STUDY_FORGE_PREVIEW_DIR;
  const args = ['vite', 'preview', '--port', String(port), '--strictPort', ...(dir ? ['--outDir', dir] : [])];
  server = spawn('npx', args, { cwd: path.join(__dirname, '..'), stdio: 'ignore', detached: true });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(url)).ok) break; } catch { /* starting */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  browser = await chromium.launchPersistentContext(path.join(work, 'profile'), {
    viewport: { width: 320, height: 690 }, isMobile: true, hasTouch: true, serviceWorkers: 'block',
  });
  await returningStudent(browser);
  page = browser.pages()[0] ?? await browser.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
});
after(async () => {
  await browser?.close();
  try { if (server) process.kill(-server.pid); } catch { /* stopped */ }
  fs.rmSync(work, { recursive: true, force: true });
  assert.deepEqual(errors, []);
});

const query = () => page.getByLabel('Search everything');
const scope = () => page.getByLabel('Search in');
const group = name => page.getByTestId(`search-${name}`);

async function fit() {
  const layout = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  assert.ok(layout[0] <= layout[1], `document wider than screen: ${layout}`);
}

test('phone Search groups local files, notes, and assignments without duplicate file titles', { timeout: 40000 }, async () => {
  await page.goto(url + '#/notes');
  await page.getByRole('button', { name: 'New note' }).first().click();
  await page.getByLabel('Title', { exact: true }).fill('Water cycle notes');
  await page.locator('textarea.note-body').fill('Evaporation notes for the next lab.');
  await page.getByTestId('save-status').getByText(/^Saved$/i).waitFor();
  await page.goto(url + '#/planner');
  await page.getByRole('button', { name: 'Add item' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Water cycle assignment');
  await page.getByRole('button', { name: 'Save item' }).click();
  await page.getByRole('link', { name: 'Water cycle assignment' }).waitFor();
  await page.goto(url + '#/library');
  const name = 'Water-cycle-notes-' + 'FilenameWithoutAnySpaces'.repeat(6) + '.txt';
  await page.getByTestId('file-input').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from('Water cycle handout. Condensation forms clouds.') });
  await page.getByRole('link', { name, exact: true }).waitFor();
  await page.getByRole('button', { name: 'Clear finished' }).click();
  await page.goto(url + '#/search');
  await page.getByRole('heading', { name: 'What are you looking for?' }).waitFor();
  assert.equal(await query().evaluate(input => input === document.activeElement), false, 'opening Search on a touch screen leaves the keyboard closed');
  await query().fill('water cycle');
  await group('Notes').getByRole('link', { name: 'Water cycle notes' }).waitFor();
  await group('Planner').getByRole('link', { name: 'Water cycle assignment' }).waitFor();
  await group('Planner').getByText('Assignment', { exact: true }).waitFor();
  const file = group('Files').getByRole('link', { name, exact: true });
  await file.waitFor();
  await group('Files').getByText(/Condensation forms clouds/).waitFor();
  assert.equal(await file.count(), 1);
  await page.getByTestId('search-count').getByText('3 results', { exact: true }).waitFor();
  await fit();

  await page.getByRole('group', { name: 'Filter by matching category' }).getByRole('button', { name: 'Files 1' }).click();
  await page.getByTestId('search-count').getByText('1 result in Files', { exact: true }).waitFor();
  assert.equal(await scope().inputValue(), 'Files');
  assert.equal(await group('Planner').count(), 0);
  await page.reload();
  await file.waitFor();
  assert.equal(await scope().inputValue(), 'Files');
  assert.equal(await query().inputValue(), 'water cycle');
  await file.click();
  await page.getByRole('heading', { name, exact: true }).waitFor();
  await page.goBack();
  await file.waitFor();
});

test('filter empty state explains how to recover without retyping, and clear returns to the start', async () => {
  await page.goto(url + '#/search?q=water%20cycle&scope=Calendar');
  const empty = page.getByTestId('search-empty');
  await empty.getByRole('heading', { name: 'No matches found' }).waitFor();
  await empty.getByRole('button', { name: 'Search all categories (3)' }).click();
  await group('Planner').getByRole('link', { name: 'Water cycle assignment' }).waitFor();
  assert.equal(await query().inputValue(), 'water cycle');
  assert.equal(await scope().inputValue(), 'All');
  await query().fill('anunmatchedword'.repeat(20));
  await empty.getByRole('button', { name: 'Clear search' }).waitFor();
  await fit();
  await empty.getByRole('button', { name: 'Clear search' }).click();
  await page.getByRole('heading', { name: 'What are you looking for?' }).waitFor();
  assert.equal(await query().inputValue(), '');
  assert.equal(await query().evaluate(input => input === document.activeElement), true);
});

test('a long result list can expand without changing the query or hiding the later matches', async () => {
  await page.goto(url + '#/notes');
  await page.getByRole('button', { name: 'New note' }).first().waitFor();
  await page.evaluate(async () => {
    const { name } = (await indexedDB.databases()).find(entry => entry.name?.startsWith('study-forge'));
    await new Promise((resolve, reject) => {
      const open = indexedDB.open(name);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('notes', 'readwrite');
        const store = tx.objectStore('notes');
        const now = Date.now();
        for (let index = 1; index <= 18; index++) store.put({ id: crypto.randomUUID(), title: `Mock folder result ${index}`, body: 'riverfinding', courseId: null, topicId: null, materialId: null, createdAt: now, updatedAt: now });
        tx.onerror = () => reject(tx.error);
        tx.oncomplete = () => { db.close(); resolve(); };
      };
    });
  });
  await page.goto(url + '#/search?q=riverfinding&scope=Notes');
  await page.getByTestId('search-count').getByText('18 results in Notes').waitFor();
  assert.equal(await group('Notes').getByRole('link').count(), 15);
  await group('Notes').getByRole('button', { name: 'Show more Notes results' }).click();
  assert.equal(await group('Notes').getByRole('link').count(), 18);
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="search-Notes"] li a')[15] === document.activeElement);
  assert.equal(await query().inputValue(), 'riverfinding');
});
