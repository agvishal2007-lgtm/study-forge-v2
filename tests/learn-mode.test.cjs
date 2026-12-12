const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');
const port = 4916;
const base = 'http://localhost:' + port + '/';
let browser, server;
before(async () => {
  server = spawn('npx', ['--no-install','vite','preview','--port',String(port),'--strictPort'], {stdio:'ignore', detached:true});
  for (let i=0;i<100;i++) { try { if ((await fetch(base)).ok) break; } catch {} await new Promise(resolve => setTimeout(resolve,100)); }
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  try { if (server?.pid) process.kill(-server.pid,'SIGTERM'); } catch {}
});

test('guided learn interleaves misses and only credits a confirmed recall', async () => {
  const { advanceLearnRound, startLearnRound, learnChoices, usableLearnCards } = await import('../src/data/learnMode.ts');
  const cards = [
    {id:'a',front:'Water turns into vapor',back:'Evaporation'},
    {id:'b',front:'Vapor turns into water',back:'Condensation'},
    {id:'c',front:'Salt in water',back:'Salinity'},
  ];
  assert.equal(usableLearnCards([...cards,{...cards[0],id:'copy',back:' evaporation '}]).length,3);
  assert.equal(learnChoices(cards[0],cards,()=>0).length,3);
  assert.deepEqual(learnChoices(cards[0],cards.slice(0,2)),[]);
  assert.deepEqual(learnChoices(cards[0],[...cards,{...cards[0],id:'unknown',back:'Other'}]),[]);
  let round=startLearnRound(cards);
  round=advanceLearnRound(round,'recalled',true);
  assert.equal(round.recalled.length,0);
  for(let i=0;i<3;i++) round=advanceLearnRound(round,'learned',true);
  round=advanceLearnRound(round,'retry',true);
  assert.deepEqual(round.queue.map(x=>[x.id,x.step]),[['b','recognize'],['c','recognize'],['a','teach']]);
  round=advanceLearnRound(round,'recognized',true);
  assert.equal(round.recalled.length,0,'recognition is not recall');
  round=advanceLearnRound(round,'recognized',true);
  round=advanceLearnRound(round,'learned',true);
  round=advanceLearnRound(round,'recalled',true);
  assert.deepEqual(round.recalled,['b']);
  assert.deepEqual(round.missed,['a']);
});

test('mobile Guided Learn reviews a deck, shows feedback, pauses and leaves card scheduling untouched', async t => {
  const context = await browser.newContext({viewport:{width:320,height:805},serviceWorkers:'block'});
  t.after(() => context.close());
  await returningStudent(context);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(base + '#/cards');
  await page.getByLabel('New deck').fill('Water cycle');
  await page.getByRole('button',{name:'Create deck'}).press('Enter');
  await page.getByRole('heading',{name:'Water cycle',exact:true}).waitFor();
  const deckUrl=page.url();
  for(const [front,back] of [['Water becomes vapor','Evaporation'],['Vapor becomes water','Condensation'],['Salt in water','Salinity']]){
    await page.getByLabel('Front',{exact:true}).fill(front);
    await page.getByLabel('Back',{exact:true}).fill(back);
    await page.getByRole('button',{name:'Add card'}).press('Enter');
    await page.getByTestId('card-row').getByText(front,{exact:true}).waitFor();
  }
  await page.getByRole('link',{name:'Learn this deck'}).click();
  await page.getByRole('button',{name:'Start learning this deck'}).press('Enter');
  const round=page.getByRole('region',{name:'Guided Learn round'});
  await round.getByRole('heading',{name:'Study the idea'}).waitFor();
  await round.getByText('Evaporation',{exact:true}).waitFor();
  for(let i=1;i<=3;i++) {
    await round.getByText(`Idea ${i} of 3`,{exact:true}).waitFor();
    await round.getByText('Group 1 of 1 · 0 of 3 recalled',{exact:true}).waitFor();
    await round.getByRole('button',{name:'Continue',exact:true}).press('Enter');
  }
  await round.getByRole('heading',{name:'Choose the answer'}).waitFor();
  await round.getByRole('button',{name:'Salinity',exact:true}).press('Space');
  await round.getByRole('button',{name:'Check choice'}).press('Enter');
  await round.getByText(/Not quite/).waitFor();
  await round.getByRole('button',{name:'Continue',exact:true}).press('Enter');
  await round.getByText('Vapor becomes water',{exact:true}).waitFor();
  await round.getByRole('button',{name:'Pause round'}).click();
  await page.getByRole('heading',{name:'Paused for now'}).waitFor();
  await page.getByRole('button',{name:'Resume this round'}).click();
  await round.getByText('Vapor becomes water',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true);
  await page.goto(deckUrl);
  await page.getByRole('link',{name:'Review 3 due',exact:true}).waitFor();
});

test('saved answer checking preserves case, units and signs, while ignoring surrounding spaces', async () => {
  const { matchesLearnAnswer } = await import('../src/data/learnMode.ts');
  assert.equal(matchesLearnAnswer('  Retained   earnings ', 'Retained earnings'), true);
  assert.equal(matchesLearnAnswer('200 mL', '200 ML'), false);
  assert.equal(matchesLearnAnswer('+12', '-12'), false);
  assert.equal(matchesLearnAnswer('4.0', '40'), false);
  assert.equal(matchesLearnAnswer('   ', ''), false);
});

test('a written match is checked automatically against a saved answer without a web request', async t => {
  const context = await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  t.after(() => context.close());
  await returningStudent(context);
  const external = [];
  await context.route('https://**/*', route => { external.push(new URL(route.request().url()).hostname); return route.abort(); });
  const page = await context.newPage();
  await page.goto(base + '#/study');
  await page.getByRole('link',{name:'Create lesson from my materials'}).click();
  await page.getByText('Paste your notes',{exact:true}).click();
  await page.getByLabel('Text to study').fill('Q: What is working capital?\nA: Current assets minus current liabilities.');
  assert.equal(await page.getByLabel('Original website link (optional)').count(),0);
  await page.getByRole('button',{name:'Preview from selected sources'}).click();
  await page.getByRole('heading',{name:'Guided Learn preview'}).waitFor();
  assert.equal(await page.getByRole('button',{name:/Ask about the sources/i}).count(),0);
  await page.getByRole('button',{name:'Start Guided Learn'}).click();
  const round = page.getByRole('region',{name:'Guided Learn round'});
  await round.getByRole('heading',{name:'Study the idea'}).waitFor();
  await round.getByRole('button',{name:'Continue',exact:true}).click();
  await round.getByRole('heading',{name:'Recall it without choices'}).waitFor();
  await round.getByLabel('Your answer').fill('Current assets minus current liabilities.');
  await round.getByRole('button',{name:'Compare with saved answer'}).click();
  await round.getByText('Correct. Your answer matches the saved material.',{exact:true}).waitFor();
  await round.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByRole('heading',{name:'Group complete'}).waitFor();
  assert.deepEqual(external,[]);
});
