const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { spawn } = require('node:child_process');
const { readFile } = require('node:fs/promises');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');
const port = process.env.MULTI_STUDY_PORT || '4698';
const base = `http://localhost:${port}/`;
let browser, server;
before(async () => {
  server = spawn('npx', ['--no-install','vite','preview','--outDir','dist-account','--port',port,'--strictPort'], { stdio:'ignore', detached:true });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base)).ok) break; } catch {} await new Promise(r => setTimeout(r,100)); }
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  try { if (server?.pid) process.kill(-server.pid, 'SIGTERM'); } catch {}
});
async function fixture(t) {
  const context = await browser.newContext({ viewport:{ width:320,height:800 }, serviceWorkers:'block', acceptDownloads:true });
  t.after(() => context.close());
  await returningStudent(context);
  await context.addInitScript(() => Object.defineProperty(window, 'LanguageModel', { configurable:true,value:undefined }));
  const page = await context.newPage();
  page.setDefaultTimeout(14000);
  await page.goto(base+'#/notes');
  await page.getByRole('heading', { name:'Notes',exact:true }).waitFor();
  await page.evaluate(() => new Promise((resolve,reject) => {
    const request = indexedDB.open('study-forge');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result, tx = db.transaction(['notes','materials','transcripts'],'readwrite');
      tx.onerror = () => reject(tx.error);
      tx.oncomplete = () => { db.close(); resolve(); };
      const common = { createdAt:20,updatedAt:20,courseId:null,topicId:null,materialId:null };
      tx.objectStore('notes').put({ ...common,id:'stars-note',title:'Stars class note',body:'A telescope collects light from distant galaxies.' });
      tx.objectStore('notes').put({ ...common,id:'weather-note',title:'Weather notes',body:'Fog forms when moisture condenses near the ground.' });
      for (const [id,name,mimeType,quote] of [
        ['recording-video','Field lecture.mp4','video/mp4','Capillaries exchange oxygen with nearby tissues.'],
        ['recording-audio','Lab discussion.mp3','audio/mpeg','River currents transport sediment during floods.'],
      ]) {
        tx.objectStore('materials').put({ ...common,id,name,mimeType,kind:'upload',status:'active',size:1,statusAt:20,hash:'' });
        tx.objectStore('transcripts').put({ materialId:id,text:quote,segments:[{id:'intro',text:quote,startMs:4000,endMs:9000}],createdAt:20,updatedAt:20,model:'fixture' });
      }
    };
  }));
  await page.goto(base+'#/library');
  await page.getByTestId('file-input').setInputFiles({ name:'Ocean reading.txt',mimeType:'text/plain',
    buffer:Buffer.from('Ocean salinity changes when evaporation removes water from the surface.') });
  await page.getByRole('link',{name:'Ocean reading.txt',exact:true}).waitFor();
  await page.getByRole('link',{name:'Create from study materials',exact:true}).click();
  await page.getByRole('heading',{name:'Create from study materials',exact:true}).waitFor();
  await page.getByTestId('study-source-picker').locator('summary').click();
  return page;
}
test('combines a text reading and note into cards, keeps original sources, and verifies an exact quote', async t => {
  const page = await fixture(t);
  await page.getByRole('checkbox',{name:'Stars class note'}).check();
  await page.getByRole('checkbox',{name:'Ocean reading.txt'}).check();
  await page.locator('[name="make-output"][value="cards"]').check();
  await page.getByLabel('Title (optional)').fill('Week 2 mixed review');
  await page.getByRole('button',{name:'Preview from selected sources'}).click();
  const section=page.getByRole('region',{name:'Flashcards preview'});
  await section.getByText(/distant/).waitFor();
  await section.getByText(/evaporation/).waitFor();
  await section.getByText('Ask about the selected materials', { exact:true }).click();
  await section.getByLabel('Your question').fill('What does a telescope collect?');
  await section.getByRole('button',{name:'Ask Study Forge'}).click();
  await section.locator('blockquote').getByText(/collects light from distant galaxies/).waitFor();
  await section.getByText('Ask about the selected materials', { exact:true }).click();

  await section.getByText('Find and verify a quote',{exact:true}).click();
  await section.getByLabel('Quote to verify').fill('light from distant galaxies');
  await section.getByRole('button',{name:'Find exact matches'}).click();
  await section.locator('mark').getByText('light from distant galaxies',{exact:true}).waitFor();
  const [note]=await Promise.all([page.waitForEvent('popup'), section.getByRole('link',{name:'Open highlighted passage (new tab)'}).click()]);
  await note.getByTestId('cited-source').locator('mark').getByText('light from distant galaxies',{exact:true}).waitFor();
  await note.close();
  await section.getByRole('button',{name:'Save flashcards'}).click();
  await page.getByRole('heading',{name:'Week 2 mixed review',exact:true}).waitFor();
  assert.ok((await page.getByRole('link',{name:/Open source note/i}).count()) >= 1);
  assert.ok((await page.getByRole('link',{name:/Open source file/i}).count()) >= 1);
  await page.getByRole('link',{ name:'Reuse these cards', exact:true }).click();
  await page.getByRole('heading',{ name:'Create from study materials', exact:true }).waitFor();
  await page.getByTestId('study-source-picker').locator('summary').click();
  assert.equal(await page.getByRole('checkbox',{ name:'Week 2 mixed review', exact:true }).isChecked(),true);
  await page.locator('[name="make-output"][value="summary"]').check();
  await page.getByRole('button',{ name:'Preview from selected sources', exact:true }).click();
  await page.getByRole('region',{ name:'Summary preview' }).getByText(/distant/).first().waitFor();

});
test('the source drop-down filters sources and previews multiple outputs independently', async t => {
  const page = await fixture(t);
  const picker = page.getByTestId('study-source-picker');
  await page.getByLabel('Find a source').fill('stars');
  await picker.getByRole('checkbox',{name:'Stars class note',exact:true}).check();
  assert.equal(await picker.getByRole('checkbox',{name:'Ocean reading.txt',exact:true}).count(),0);
  await page.getByLabel('Find a source').fill('ocean');
  await picker.getByRole('checkbox',{name:'Ocean reading.txt',exact:true}).check();
  await picker.locator('summary').click();
  assert.equal(await page.getByTestId('study-source-selection').innerText(),'2 sources selected');
  assert.equal(await page.getByRole('option',{name:'Matching game',exact:true}).count(),0);
  await page.getByText('Add other outputs',{exact:false}).first().click();
  await page.getByRole('checkbox',{name:'Flashcards',exact:true}).check();
  await page.getByRole('button',{name:'Preview from selected sources'}).click();
  await page.getByRole('heading',{name:'Study notes preview',exact:true}).waitFor();
  await page.getByText(/Flashcards preview ·/).click();
  await page.getByRole('button',{name:'Save flashcards',exact:true}).click();
  await page.getByRole('link',{name:'Open saved flashcards',exact:true}).waitFor();
  await page.getByRole('button',{name:'Save study notes',exact:true}).click();
  await page.getByRole('link',{name:'Open saved study notes',exact:true}).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth),true);
});

test('Guided Learn teaches a saved note without creating a flashcard deck', async t => {
  const page = await fixture(t);
  await page.goto(base + '#/notes/stars-note');
  await page.getByRole('link',{name:'Learn this note',exact:true}).click();
  assert.equal(await page.locator('[name="make-output"]:checked').inputValue(),'learn');
  await page.getByRole('button',{name:'Preview from selected sources'}).click();
  await page.getByRole('button',{name:'Start Guided Learn'}).click();
  await page.getByRole('heading',{name:'Study the idea'}).waitFor();
  await page.getByText(/distant galaxies/).last().waitFor();
  await page.getByRole('link',{name:/Open source note/}).waitFor();
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await page.getByRole('heading',{name:'Recall it without choices'}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'Saved answer'}).count(),0);
  await page.getByLabel('Your answer').fill('It collects light from galaxies.');
  await page.getByRole('button',{name:'Compare with saved answer'}).click();
  await page.getByText(/Your wording differs from the saved answer/).waitFor();
  await page.getByRole('button',{name:'I recalled it'}).click();
  await page.getByRole('heading',{name:'Group complete'}).waitFor();
  await page.goto(base + '#/cards');
  await page.getByText(/No decks yet/).waitFor();
});

test('creates a typed recall deck directly from a saved note', async t => {
  const page = await fixture(t);
  await page.getByRole('checkbox',{name:'Stars class note'}).check();
  await page.locator('[name="make-output"][value="recall"]').check();
  await page.getByLabel('Title (optional)').fill('Stars typed recall');
  await page.getByRole('button',{name:'Preview from selected sources'}).click();
  await page.getByRole('button',{name:'Save and start typed recall'}).click();
  await page.getByRole('heading',{name:'Typed recall',exact:true}).waitFor();
  assert.match(new URL(page.url()).hash,/\/review\/games\?mode=recall&deck=/);
  assert.equal(await page.getByLabel('Flashcard deck').locator('option:checked').textContent(),'Stars typed recall');
  await page.getByRole('button',{name:'Start typed recall'}).click();
  await page.getByRole('region',{name:'Typed recall round'}).waitFor();
});

test('creates one downloadable podcast from note, MP3 and MP4 sources with a timestamp citation', async t => {
  const page = await fixture(t);
  for (const name of ['Weather notes','Field lecture.mp4','Lab discussion.mp3']) await page.getByRole('checkbox',{name,exact:true}).check();
  await page.locator('[name="make-output"][value="podcast"]').check();
  await page.getByRole('button',{name:'Preview from selected sources'}).click();
  const section=page.getByRole('region',{name:'Podcast preview'});
  await section.getByText('Read the episode script',{exact:true}).click();
  await section.getByText(/capillaries exchange/i).waitFor();
  await section.getByText(/transport sediment/i).waitFor();
  await section.getByText(/fog forms/i).waitFor();
  await section.getByText('Ask a question before making audio',{exact:true}).click();
  await section.getByLabel('Your question').fill('What do capillaries exchange?');
  await section.getByRole('button',{name:'Ask Study Forge'}).click();
  const cited = section.getByRole('link',{name:/Open recording at 0:04/});
  assert.match(await cited.getAttribute('href'), /files\/recording-video\?atMs=4000&cite=/);
  await section.getByText('Make mixed-source podcast audio',{exact:true}).click();
  await section.getByRole('button',{name:'Make podcast audio file'}).click();
  const [wav] = await Promise.all([page.waitForEvent('download'),section.getByRole('link',{name:'Download podcast audio (.wav)'}).click()]);
  assert.equal(wav.suggestedFilename(),'study-forge-mixed-source-podcast.wav');
  const bytes = await readFile(await wav.path());
  assert.equal(bytes.subarray(0,4).toString(),'RIFF');
  assert.equal(bytes.subarray(8,12).toString(),'WAVE');
  assert.equal(await page.evaluate(() => document.querySelector('main').scrollWidth <= document.querySelector('main').clientWidth+1), true);
});

test('an unreadable selected file blocks the preview instead of silently dropping it', async t => {
  const page = await fixture(t);
  await page.goto(base+'#/library');
  await page.getByTestId('file-input').setInputFiles({ name:'unknown-format.bin',mimeType:'application/octet-stream',buffer:Buffer.from('file') });
  await page.getByRole('link',{ name:'unknown-format.bin',exact:true }).waitFor();
  await page.getByRole('link',{ name:'Create from study materials',exact:true }).click();
  await page.getByTestId('study-source-picker').locator('summary').click();
  await page.getByRole('checkbox',{ name:'unknown-format.bin',exact:true }).check();
  await page.getByRole('checkbox',{ name:'Stars class note',exact:true }).check();
  await page.getByRole('button',{ name:'Preview from selected sources' }).click();
  await page.getByRole('alert').getByText(/cannot read study text/).waitFor();
  assert.equal(await page.getByRole('heading',{ name:'Study notes preview' }).count(),0);
  await page.getByRole('button',{name:'Remove unreadable sources and paste text'}).click();
  const paste = page.getByLabel('Text to study');
  await page.waitForFunction(() => document.activeElement === document.querySelector('.multi-study-paste textarea'));
  assert.equal(await page.getByTestId('study-source-selection').innerText(),'1 source selected');
  assert.equal(await page.getByRole('checkbox',{name:'Stars class note',exact:true}).isChecked(),true);
  await paste.fill('Photosynthesis uses light energy to make sugars.');
  await page.getByRole('button',{ name:'Preview from selected sources' }).click();
  await page.getByRole('region',{name:'Study notes preview'}).waitFor();
  await page.goto(base+'#/library');
  await page.getByRole('link',{name:'unknown-format.bin',exact:true}).waitFor();
});

test('empty source picker explains the limit separately and offers a phone-sized Library button', async t => {
  const context = await browser.newContext({ viewport: { width: 320, height: 760 }, serviceWorkers: 'block' });
  t.after(() => context.close());
  await returningStudent(context);
  const page = await context.newPage();
  await page.goto(base + '#/study/create');
  await page.getByTestId('study-source-picker').locator('summary').click();
  await page.getByText(/No sources yet/).waitFor();
  await page.getByTestId('study-source-selection').filter({ hasText: /^No sources selected$/ }).waitFor();
  await page.getByText('Choose up to 10 sources. Pasted text counts as one source.').waitFor();
  const button = page.getByRole('link', { name: 'Open Library', exact: true });
  assert.ok(await button.evaluate(el => el.classList.contains('button') && el.getBoundingClientRect().height >= 44
    && getComputedStyle(el).textDecorationLine === 'none' && el.getBoundingClientRect().right <= innerWidth));
  await button.click();
  await page.getByRole('heading', { name: 'Library', exact: true }).waitFor();
});

test('ten sources work across practice and podcasts and the eleventh stays unselected', async t => {
  const page = await fixture(t);
  await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('study-forge');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result, tx = db.transaction('notes', 'readwrite');
      tx.onerror = () => reject(tx.error);
      tx.oncomplete = () => { db.close(); resolve(); };
      for (let i = 1; i <= 11; i++) tx.objectStore('notes').put({
        id: 'limit-note-' + i, title: 'Source ' + i, body: 'Source number ' + i + ' has a unique passage about studying the natural world.',
        createdAt: 20, updatedAt: 20, courseId: null, topicId: null, materialId: null,
      });
    };
  }));
  await page.reload();
  await page.getByTestId('study-source-picker').locator('summary').click();
  for (let i = 1; i <= 10; i++) await page.getByRole('checkbox', { name: 'Source ' + i, exact: true }).check();
  assert.equal(await page.getByTestId('study-source-selection').innerText(), '10 sources selected');
  assert.equal(await page.getByRole('checkbox', { name: 'Source 11', exact: true }).isDisabled(), true);
  await page.getByText('Add pasted text or a web excerpt', { exact: true }).click();
  assert.equal(await page.getByLabel('Text to study').isDisabled(), true);
  await page.locator('[name="make-output"][value="notes"]').check();
  await page.getByRole('button', { name: 'Preview from selected sources' }).click();
  await page.getByRole('region', { name: 'Study notes preview' }).getByText('Source 10', { exact: true }).first().waitFor();
  await page.locator('[name="make-output"][value="podcast"]').check();
  await page.getByText('Read the episode script', { exact: true }).click();
  await page.getByText(/Source number 10 has a unique passage/).first().waitFor();
  await page.getByRole('button', { name: 'Remove Source 10', exact: true }).click();
  await page.getByLabel('Text to study').fill('This is another readable excerpt for studying.');
  assert.equal(await page.getByTestId('study-source-selection').innerText(), '10 sources selected');
  assert.equal(await page.getByRole('checkbox', { name: 'Source 11', exact: true }).isDisabled(), true);
});

test('Library hands seven or ten selected files to a same-course builder, but explains eleven', async t => {
  const page = await fixture(t);
  await page.evaluate(() => new Promise((resolve,reject) => {
    const q = indexedDB.open('study-forge');
    q.onerror = () => reject(q.error);
    q.onsuccess = () => {
      const db=q.result, tx=db.transaction(['materials','courses'],'readwrite');
      tx.onerror=()=>reject(tx.error);tx.oncomplete=()=>{db.close();resolve();};
      tx.objectStore('courses').put({id:'lab-course',name:'Lab Course',status:'active',code:'',term:'',color:'#001122',position:0,statusAt:3,createdAt:3,updatedAt:3});
      for(let n=1;n<=11;n++) tx.objectStore('materials').put({id:'bulk-'+n,name:'Bulk source '+n+'.txt',mimeType:'text/plain',kind:'upload',status:'active',size:1,hash:'bulk-'+n,courseId:'lab-course',topicId:null,statusAt:3,createdAt:3,updatedAt:3,url:'',category:'other'});
    };
  }));
  await page.goto(base+'#/library');
  const action=page.getByRole('link',{name:'Study selected files',exact:true});
  for(let n=1;n<=7;n++) await page.getByRole('checkbox',{name:'Select Bulk source '+n+'.txt',exact:true}).check();
  assert.equal(new URLSearchParams((await action.getAttribute('href')).split('?')[1]).getAll('material').length,7);
  for(let n=8;n<=10;n++) await page.getByRole('checkbox',{name:'Select Bulk source '+n+'.txt',exact:true}).check();
  assert.equal(new URLSearchParams((await action.getAttribute('href')).split('?')[1]).getAll('material').length,10);
  const eleventh=page.getByRole('checkbox',{name:'Select Bulk source 11.txt',exact:true});
  await eleventh.check();
  await page.getByText('Choose up to 10 files to study together.',{exact:true}).waitFor();
  assert.equal(await action.count(),0);
  await eleventh.uncheck();
  await action.click();
  const saveUnder=page.getByLabel('Save under');
  await saveUnder.getByRole('option',{name:'Lab Course',exact:true}).waitFor({state:'attached'});
  assert.equal(await saveUnder.inputValue(),'lab-course');
  assert.equal(await page.getByTestId('study-source-selection').innerText(),'10 sources selected');
  await page.getByRole('button',{name:'Remove Bulk source 7.txt',exact:true}).click();
  const picker=page.getByTestId('study-source-picker');
  await picker.locator('summary').click();
  await picker.getByRole('checkbox',{name:'Stars class note',exact:true}).check();
  assert.equal(await saveUnder.inputValue(),'');
});

test('the elementary study builder offers quizzes without suggesting timed exams',async t=>{
  const page=await fixture(t);
  await page.goto(base+'#/settings/school');
  await page.getByTestId('school-level').selectOption('elementary');
  await page.goto(base+'#/study/create?output=exam');
  const type=page.getByRole('radiogroup',{name:'What do you want to make?'});
  assert.equal(await type.locator('input:checked').inputValue(),'notes');
  assert.equal(await type.getByRole('radio',{name:/^Timed practice test/}).count(),0);
  assert.equal(await type.getByRole('radio',{name:/^Practice quiz/}).count(),1);
});
