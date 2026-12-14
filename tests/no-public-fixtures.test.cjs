const assert = require('node:assert/strict');
const { readdirSync, readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const { test } = require('node:test');
const returningStudent = require('./returningStudent.cjs');

test('standard build ships no demo payload or creation paths, even with old fixture bookmarks', async t => {
  const tour = readFileSync(resolve('src/features/walkthrough/steps.ts'), 'utf8');
  assert.equal([...tour.matchAll(/^\s{4}id: '[^']+'/gm)].length, 21);
  const dist = resolve(process.env.STUDYFORGE_PRODUCTION_DIST || 'dist');
  const assetDir = resolve(dist, 'assets');
  const payload = /Sample: Accounting Basics|How accounting keeps score|Add example lesson|Optional Study Forge example|Open an optional Study example|Load a sample|See a sample revision/;
  for (const asset of readdirSync(assetDir).filter(name => name.endsWith('.js'))) {
    assert.doesNotMatch(readFileSync(resolve(assetDir, asset), 'utf8'), payload, asset);
  }

  const port = Number(process.env.STUDYFORGE_PRODUCTION_TEST_PORT || 4529);
  const origin = 'http://localhost:' + port + '/';
  const preview = spawn('npx', ['vite', 'preview', '--outDir', dist, '--port', String(port), '--strictPort'], { stdio:'ignore', detached:true });
  t.after(() => { try { process.kill(-preview.pid); } catch {} });
  let ready = false;
  for (let i = 0; i < 90; i++) {
    try { if ((await fetch(origin)).ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, 'production preview started');
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ serviceWorkers:'block' });
  await returningStudent(context);
  const page = await context.newPage();
  for (const [route, heading] of [
    ['study?examples=1', 'Study'],
    ['help', /Academy/],
    ['help/lessons/guided-lessons', 'Guided lessons in Study'],
    ['notes/draft-review', 'Check my writing'],
    ['study?examples=1', 'Study'],
  ]) {
    await page.goto(origin + '#/' + route);
    await page.getByRole('heading', {name:heading}).first().waitFor();
    assert.doesNotMatch(await page.locator('body').innerText(), payload);
    assert.equal(await page.locator('a[href*="examples=1"]').count(), 0);
  }
  await page.getByRole('link', { name:'Create lesson from my materials', exact:true }).waitFor();
  const counts = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('study-forge');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await Promise.all(['courses', 'lessons', 'checkpoints'].map(name => new Promise((resolve, reject) => {
        const request = db.transaction(name).objectStore(name).count();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      })));
    } finally { db.close(); }
  });
  assert.deepEqual(counts, [0,0,0]);

  await page.getByRole('link', {name:'Create lesson from my materials', exact:true}).click();
  await page.getByText('Paste your notes', {exact:true}).click();
  await page.getByLabel('Text to study').fill('Q: What is working capital?\nA: Current assets minus current liabilities.');
  await page.getByRole('button', {name:'Preview from selected sources'}).click();
  await page.getByRole('heading', {name:'Guided Learn preview'}).waitFor();
  await page.getByRole('button', {name:'Start Guided Learn'}).click();
  await page.getByRole('region', {name:'Guided Learn round'}).getByRole('heading', {name:'Study the idea'}).waitFor();
});
