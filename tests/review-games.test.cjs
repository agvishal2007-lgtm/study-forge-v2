const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');
const port = process.env.REVIEW_GAMES_PORT || '4699';
const base = 'http://localhost:' + port + '/';
let browser, server;
before(async () => {
  server = spawn('npx', ['--no-install', 'vite', 'preview', '--outDir', process.env.REVIEW_GAMES_DIST || 'dist', '--port', port, '--strictPort'], {stdio:'ignore', detached:true});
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

async function phone(t, route) {
  const context = await browser.newContext({ viewport:{ width:320, height:800 }, serviceWorkers:'block' });
  t.after(() => context.close());
  await returningStudent(context);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(base + '#' + route);
  return page;
}

test('category rules reject ambiguity and keep user-provided labels', async () => {
  const { readSortItems, shuffleReviewItems } = await import('../src/data/reviewGames.ts');
  assert.match(readSortItems('Asset | Cash\nLiability | cash').error, /two categories/);
  assert.match(readSortItems('Asset | Cash | savings').error, /Line 1/);
  assert.match(readSortItems('Asset | Cash\nAsset | Inventory').error, /two different categories/);
  const source = readSortItems('Asset | Cash\nasset | Inventory\nLiability | Loan\nAsset | CASH');
  assert.deepEqual(source.items, [{category:'Asset',item:'Cash'},{category:'Asset',item:'Inventory'},{category:'Liability',item:'Loan'}]);
  const shuffled = shuffleReviewItems(source.items, () => 0);
  assert.deepEqual(shuffled.map(row => row.item), ['Inventory', 'Loan', 'Cash']);
  assert.equal(source.items[0].item,'Cash');
});

test('typed recall works by keyboard on a phone and never changes a deck', async t => {
  const page = await phone(t, '/cards');
  await page.getByLabel('New deck').fill('Ocean deck');
  await page.getByRole('button',{name:'Create deck',exact:true}).press('Enter');
  await page.getByRole('heading',{name:'Ocean deck',exact:true}).waitFor();
  for (const [front, back] of [['What removes water?', 'Evaporation'], ['What measures salt?', 'Salinity']]) {
    await page.getByLabel('Front',{exact:true}).fill(front);
    await page.getByLabel('Back',{exact:true}).fill(back);
    await page.getByRole('button',{name:'Add card',exact:true}).press('Enter');
    await page.getByTestId('card-row').getByText(front,{exact:true}).waitFor();
  }
  const id = new URL(page.url()).hash.split('/').at(-1);
  await page.goto(base + '#/review/games?mode=recall&deck=' + id);
  await page.getByRole('button',{name:'Start typed recall',exact:true}).press('Enter');
  const round = page.getByRole('region',{name:'Typed recall round'});
  await round.getByRole('heading',{name:'What removes water?',exact:true}).waitFor();
  assert.equal(await page.getByText('Evaporation',{exact:true}).count(),0);
  await page.getByLabel('Your answer').fill('Water turns into vapor.');
  await page.getByRole('button',{name:'Reveal answer'}).press('Enter');
  await page.getByText('Evaporation',{exact:true}).waitFor();
  assert.equal(await page.getByLabel('Your answer').inputValue(),'Water turns into vapor.');
  await page.getByRole('button',{name:'I remembered it',exact:true}).press('Space');
  await round.getByRole('heading',{name:'What measures salt?',exact:true}).waitFor();
  await page.getByRole('button',{name:'I don’t know yet'}).press('Enter');
  await page.getByRole('button',{name:'Practice it again'}).press('Enter');
  await round.getByText('You remembered 1 of 2.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Retry missed prompts'}).press('Enter');
  await round.getByText('Prompt 1 of 1',{exact:true}).waitFor();
  await round.getByRole('heading',{name:'What measures salt?',exact:true}).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth),true);
  await page.goto(base + '#/cards/' + id);
  await page.getByRole('link',{name:'Review 2 due'}).waitFor();
});

test('category sort uses only explicit categories, gives feedback, and retries a miss', async t => {
  const page = await phone(t, '/review/games?mode=sort');
  assert.equal(await page.getByRole('navigation',{name:'Main',exact:true}).getByRole('link',{name:'Review',exact:true}).getAttribute('aria-current'),'location');
  assert.equal(await page.getByRole('navigation',{name:'Review tools',exact:true}).getByRole('link',{name:'Games',exact:true}).getAttribute('aria-current'),'page');
  const input = page.getByLabel('Categories and items');
  await input.fill('Asset | Cash\nLiability | Cash');
  await page.getByRole('button',{name:'Start category sort'}).press('Enter');
  await page.getByRole('alert').getByText(/two categories/).waitFor();
  await input.fill('Asset | Cash\nLiability | Loan');
  await page.getByRole('button',{name:'Start category sort'}).press('Enter');
  const round = page.getByRole('region',{name:'Category sort round'});
  for (const correct of [false, true]) {
    const item = await round.getByRole('heading').innerText();
    const category = item === 'Cash' ? 'Asset' : 'Liability';
    await page.getByLabel('Which category?').selectOption(correct ? category : category === 'Asset' ? 'Liability' : 'Asset');
    await page.getByRole('button',{name:'Check category'}).press('Enter');
    await round.getByText(correct ? /Correct/ : /Not quite/).waitFor();
    await page.getByRole('button',{name:'Continue'}).press('Enter');
  }
  await round.getByText('You sorted 1 of 2 correctly.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Retry missed items'}).press('Space');
  await round.getByText('Item 1 of 1',{exact:true}).waitFor();
  assert.equal(await page.getByLabel('Which category?').locator('option').count(),3);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth),true);
});
