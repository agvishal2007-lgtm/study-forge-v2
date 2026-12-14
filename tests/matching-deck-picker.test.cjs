const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');
const port = process.env.MATCH_PICKER_PORT || '4791';
const base = 'http://localhost:' + port + '/';
let browser, server;
before(async () => {
  server = spawn('npx', ['--no-install', 'vite', 'preview', '--outDir', process.env.MATCH_PICKER_DIST || 'dist', '--port', port, '--strictPort'], {stdio:'ignore', detached:true});
  for (let i=0;i<100;i++) {
    try { if ((await fetch(base)).ok) break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  try { if (server?.pid) process.kill(-server.pid, 'SIGTERM'); } catch {}
});

test('Matching opens just the deck picker and plays existing cards without copying or rating them', async t => {
  const context = await browser.newContext({ viewport:{ width:320,height:800 }, serviceWorkers:'block' });
  t.after(() => context.close());
  await returningStudent(context);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(base + '#/review');
  // With no decks yet, Review leads to making cards instead of an empty game.
  await page.getByRole('link', { name:'More study games', exact:true }).waitFor();
  assert.equal(await page.getByRole('link', { name:'Open Matching', exact:true }).count(), 0);
  await page.goto(base + '#/review/matching');
  await page.getByText(/No flashcard decks yet/).waitFor();
  await page.getByRole('link', {name:'Open Flashcards',exact:true}).click();
  await page.getByLabel('New deck').fill('One pair only');
  await page.getByRole('button',{name:'Create deck',exact:true}).press('Enter');
  async function add(front,back) {
    await page.getByLabel('Front',{exact:true}).fill(front);
    await page.getByLabel('Back',{exact:true}).fill(back);
    await page.getByRole('button',{name:'Add card',exact:true}).press('Enter');
    await page.getByTestId('card-row').getByText(front,{exact:true}).waitFor();
  }
  await add('Only prompt', 'Only answer');
  await page.goto(base + '#/cards');
  await page.getByLabel('New deck').fill('Geography deck');
  await page.getByRole('button',{name:'Create deck',exact:true}).press('Enter');
  await add('Nile is a', 'River');
  await add('Everest is a', 'Mountain');
  const deckUrl = new URL(page.url()).hash;
  await page.goto(base + '#/review/games');
  await page.getByRole('link', {name:'Matching game',exact:true}).click();
  await page.waitForURL('**/#/review/matching');
  const picker = page.getByRole('combobox',{name:'Flashcard deck'});
  const start = page.getByRole('button',{name:'Start matching',exact:true});
  assert.equal(await start.isDisabled(),true);
  assert.equal(await page.getByRole('radiogroup',{name:'What do you want to make?'}).count(),0);
  await picker.selectOption({label:'One pair only'});
  await page.getByText(/needs at least 2 different prompts/).waitFor();
  assert.equal(await start.isDisabled(),true);
  await picker.selectOption({label:'Geography deck'});
  await page.getByText('2 distinct pairs are available.').waitFor();
  await start.press('Enter');
  assert.equal(new URL(page.url()).hash, deckUrl + '/match');
  await page.getByRole('button',{name:'Nile is a',exact:true}).press('Enter');
  await page.getByRole('button',{name:'River',exact:true}).press('Enter');
  await page.getByText('1 of 2 pairs matched.', {exact:true}).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth),true);
  await page.getByRole('link',{name:'Choose another deck',exact:true}).click();
  await page.waitForURL('**/#/review/matching');
  await picker.waitFor();
  assert.equal(await picker.locator('option').count(),3, 'no duplicate deck was created');
  await page.goto(base + deckUrl);
  await page.getByRole('link',{name:'Review 2 due'}).waitFor();
});
