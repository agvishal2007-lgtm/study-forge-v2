const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const returningStudent = require('./returningStudent.cjs');

const root = `http://localhost:${process.env.SF_COMBINE_PORT || 5037}/`;
let browser, server;
before(async () => {
  server = spawn('npx', ['vite','preview','--port',new URL(root).port,'--strictPort'], { stdio:'ignore', detached:true });
  for (let i = 0; i < 90; i++) {
    try { if ((await fetch(root)).ok) break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  try { if (server?.pid) process.kill(-server.pid); } catch {}
});

async function seed(t) {
  const context = await browser.newContext({ viewport:{ width:320,height:760 }, serviceWorkers:'block' });
  t.after(() => context.close());
  await returningStudent(context);
  const page = await context.newPage();
  await page.goto(root + '#/cards');
  await page.getByRole('heading', { name:'Flashcards', exact:true }).waitFor();
  await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('study-forge');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const names = ['notes','decks','cards','cardProgress','practiceSets','practiceQuestions','practiceAttempts'];
      const tx = db.transaction(names, 'readwrite');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
      const time = { createdAt: 100, updatedAt: 101 };
      const place = { courseId:null, topicId:null };
      for (const n of [1, 2]) {
        tx.objectStore('decks').put({ id:'original-deck-'+n,name:'Deck '+n,...place,...time,
          ...(n === 1 ? {sourceUrl:'https://example.com/deck'} : {}) });
        tx.objectStore('cards').put({ id:'original-card-'+n,deckId:'original-deck-'+n,front:'Repeated heading',back:'Exact answer '+n,...time,
          ...(n === 2 ? {sourceUrl:'https://example.com/card'} : {}) });
        tx.objectStore('cardProgress').put({ cardId:'original-card-'+n,stage:1,dueDate:'2099-01-01',lastRating:'Good',
          lastReviewedAt:100,reviews:1,lapses:0,updatedAt:101 });
        tx.objectStore('practiceSets').put({ id:'original-set-'+n,name:'Set '+n,...place,...time });
        tx.objectStore('practiceQuestions').put({ id:'original-question-'+n,setId:'original-set-'+n,kind:'multiple',
          prompt:'Exact prompt '+n,options:['A'+n,'B'+n],correctOption:1,accepted:[],modelAnswer:'B'+n,
          explanation:'Exact explanation '+n,topic:'Same topic',source:'https://example.com/question-'+n,...time });
        tx.objectStore('notes').put({ id:'original-note-'+n,title:'Note '+n,body:'Complete note '+n+'\n\nStudy source: https://example.com/note-'+n+'\n',materialId:null,...place,...time });
      }
    };
  }));
  return page;
}

async function saved(page, stores) {
  return page.evaluate(stores => new Promise((resolve,reject) => {
    const open = indexedDB.open('study-forge');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction(stores), result = {};
      for (const name of stores) {
        const request = tx.objectStore(name).getAll();
        request.onsuccess = () => { result[name] = request.result; };
      }
      tx.oncomplete = () => { db.close(); resolve(result); };
      tx.onabort = () => reject(tx.error);
    };
  }),stores);
}

async function choose(page, heading, first, second, output, title) {
  await page.getByRole('heading', { name:heading, exact:true }).waitFor();
  const button = page.getByRole('button', { name:'Create combined '+output, exact:true });
  assert.equal(await button.isDisabled(), true);
  await page.getByLabel('New '+output+' name').fill(title);
  await page.getByRole('checkbox', { name:first, exact:true }).check();
  assert.equal(await button.isDisabled(), true);
  await page.getByRole('checkbox', { name:second, exact:true }).check();
  assert.equal(await page.evaluate(() => document.querySelector('main').scrollWidth <= innerWidth+1),true);
  await button.click();
  await page.waitForURL(url => !url.hash.includes('/combine'));
}

test('combining flashcard decks copies exact content and sources into a fresh deck', async t => {
  const page = await seed(t);
  const originals = await saved(page, ['decks','cards','cardProgress']);
  await page.getByRole('link', { name:'Combine flashcard decks',exact:true }).click();
  await choose(page,'Combine flashcard decks','Deck 1','Deck 2','deck','Big deck');
  await page.getByRole('heading', { name:'Big deck', exact:true }).waitFor();
  const all = await saved(page, ['decks','cards','cardProgress']);
  const id = all.decks.find(item => item.name === 'Big deck').id;
  const cards = all.cards.filter(item => item.deckId === id).sort((a,b) => a.createdAt-b.createdAt);
  assert.deepEqual(cards.map(item => [item.front,item.back,item.sourceUrl]),[
    ['Repeated heading','Exact answer 1','https://example.com/deck'],['Repeated heading','Exact answer 2','https://example.com/card'],
  ]);
  assert.deepEqual(all.cards.filter(item => item.deckId !== id),originals.cards);
  assert.deepEqual(all.decks.filter(item => item.id !== id),originals.decks);
  assert.deepEqual(all.cardProgress,originals.cardProgress);
});

test('combining practice sets preserves questions, order, exact answers and source', async t => {
  const page = await seed(t);
  await page.goto(root+'#/practice');
  await page.getByRole('link', { name:'Combine practice sets',exact:true }).click();
  await choose(page,'Combine practice sets','Set 2','Set 1','practice set','Big practice set');
  await page.getByRole('heading', { name:'Big practice set',exact:true }).waitFor();
  const data = await saved(page,['practiceSets','practiceQuestions','practiceAttempts']);
  const set = data.practiceSets.find(item => item.name === 'Big practice set');
  const questions = data.practiceQuestions.filter(item => item.setId === set.id).sort((a,b) => a.createdAt-b.createdAt);
  assert.deepEqual(questions.map(item => [item.prompt,item.options,item.correctOption,item.explanation,item.source]),[
    ['Exact prompt 2',['A2','B2'],1,'Exact explanation 2','https://example.com/question-2'],
    ['Exact prompt 1',['A1','B1'],1,'Exact explanation 1','https://example.com/question-1'],
  ]);
  assert.equal(data.practiceQuestions.length,4);
  assert.deepEqual(data.practiceAttempts,[]);
});

test('combining saved notes preserves original text and links while opening a fresh note', async t => {
  const page = await seed(t);
  const originals = (await saved(page,['notes'])).notes;
  await page.goto(root+'#/notes');
  await page.getByRole('link', { name:'Combine notes',exact:true }).click();
  await choose(page,'Combine notes','Note 1','Note 2','note','Big study note');
  await page.getByLabel('Title',{ exact:true }).waitFor();
  const data = (await saved(page,['notes'])).notes;
  const copy = data.find(item => item.title === 'Big study note');
  assert.equal(await page.getByLabel('Title',{ exact:true }).inputValue(),copy.title);
  for (const note of originals) {
    assert.ok(copy.body.includes(note.body));
    assert.ok(copy.body.includes('Study source: /notes/'+note.id));
  }
  assert.deepEqual(data.filter(item => item.id !== copy.id),originals);
});
