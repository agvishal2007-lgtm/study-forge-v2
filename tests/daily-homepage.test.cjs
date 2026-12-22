const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');
const port = Number(process.env.DAILY_HOME_TEST_PORT || 4526);
const root = 'http://localhost:' + port + '/';
let browser, preview;
before(async () => {
  preview = spawn('npx', ['vite','preview','--port',String(port),'--strictPort', ...(process.env.SF_RUBRIC_TEST_DIST ? ['--outDir', process.env.SF_RUBRIC_TEST_DIST] : [])], {stdio:'ignore',detached:true});
  for (let i=0;i<90;i++) { try { if ((await fetch(root)).ok) break; } catch {} await new Promise(resolve => setTimeout(resolve,100)); }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); try { process.kill(-preview.pid); } catch {} });

async function home(t, width) {
  const context = await browser.newContext({viewport:{width,height:850},timezoneId:'America/New_York',serviceWorkers:'block'});
  t.after(() => context.close());
  await returningStudent(context);
  const page = await context.newPage();
  await page.clock.install({ time: new Date('2026-12-08T15:30:00Z') });
  await page.goto(root + '#/');
  await page.getByRole('heading',{name:/Start with one/}).waitFor();
  await page.evaluate(() => new Promise((resolve,reject) => {
    const open = indexedDB.open('study-forge');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db=open.result, tx=db.transaction(['plannerItems','calendarEvents'],'readwrite');
      tx.onabort=()=>reject(tx.error);
      tx.oncomplete=()=>{db.close();resolve();};
      const clock={createdAt:1,updatedAt:1};
      for(const [id,title,dueDate] of [['paper','History paper','2026-12-11'],['math','Math homework','2026-12-08'],['todo','Buy a notebook','']])
        tx.objectStore('plannerItems').add({id,title,dueDate,dueTime:'',courseId:null,type:id==='todo'?'To-do':'Assignment',priority:'Normal',status:'Not Started',estimateHours:null,points:null,earnedPoints:null,categoryId:null,details:'',...(id==='paper'?{googleWorkUrl:'https://docs.google.com/document/d/example-test-doc/edit'}:{}),...(id==='math'?{steps:[{id:'math-step',title:'Finish the last three problems',done:false,targetDate:'2026-12-08'}]}:{}),...clock});
      for(const [id,title,kind,startTime,location] of [['class','Algebra class','Class','11:30','Room 204'],['study','Library study','Study block','13:00','Library']])
        tx.objectStore('calendarEvents').add({id,title,kind,startTime,endTime:'',location,date:'2026-12-08',courseId:null,whatToDo:'',priority:'Normal',completed:false,seriesId:'',plannerItemId:null,source:'manual',sourceCalendar:'',hidden:false,...clock});
    };
  }));
  await page.reload();
  await page.getByTestId('daily-home').waitFor();
  return page;
}
test('home shows class times and rooms alongside deadlines and separately planned work', async t => {
  const page = await home(t,1280);
  const dashboard = page.getByTestId('daily-home');
  const schedule = dashboard.getByRole('region',{name:'Today’s schedule'});
  const work = dashboard.getByRole('region',{name:'Work to do'});
  const [a,b] = await Promise.all([schedule.boundingBox(),work.boundingBox()]);
  assert.ok(b.x>a.x+a.width && Math.abs(a.y-b.y)<2);
  const next = schedule.getByRole('listitem').filter({hasText:'Algebra class'});
  await next.getByText('Up next').waitFor();
  await next.getByText('Class · Room 204',{exact:true}).waitFor();
  await work.getByRole('heading',{name:'Suggested next step'}).waitFor();
  await work.getByText('Finish the last three problems',{exact:true}).waitFor();
  const savedDraft = dashboard.getByRole('link',{name:'Open saved work for History paper (new tab)',exact:true}).first();
  assert.match(await savedDraft.getAttribute('href'), /^https:\/\/docs\.google\.com\/document\/d\/example-test-doc\//);
  await work.getByLabel('Work day for History paper').selectOption('2026-12-08');
  await work.getByRole('button',{name:'Mark History paper done'}).waitFor();
  await work.getByLabel('Work day for History paper').selectOption('2026-12-09');
  await work.getByRole('heading',{name:'Planned for later'}).waitFor();
  await page.reload();
  await work.getByRole('heading',{name:'Planned for later'}).waitFor();
  assert.equal(await work.getByLabel('Work day for History paper').inputValue(),'2026-12-09');
  const due = await page.evaluate(() => new Promise(resolve => { const request=indexedDB.open('study-forge');request.onsuccess=()=>{const db=request.result;const read=db.transaction('plannerItems').objectStore('plannerItems').get('paper');read.onsuccess=()=>{db.close();resolve(read.result.dueDate);};};}));
  assert.equal(due,'2026-12-11');
  await work.getByRole('button',{name:'Mark Math homework done'}).click();
  await work.getByText('No work due today.').waitFor();
});
test('phone homepage stacks without overflow, and an optional greeting name is only local', async t => {
  const page = await home(t,320);
  const dashboard = page.getByTestId('daily-home');
  const [a,b] = await Promise.all([dashboard.getByRole('region',{name:'Today’s schedule'}).boundingBox(),dashboard.getByRole('region',{name:'Work to do'}).boundingBox()]);
  assert.ok(b.y>a.y+a.height && Math.abs(a.x-b.x)<2);
  const greeting = page.locator('.daily-greeting');
  await greeting.getByRole('heading',{name:'Good morning.'}).waitFor();
  await greeting.getByRole('button',{name:'Add your name'}).click();
  await greeting.getByLabel('What should Study Forge call you?').fill('Jordan');
  await greeting.getByRole('button',{name:'Save name'}).click();
  await greeting.getByRole('heading',{name:'Good morning, Jordan.'}).waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('study-forge-today-greeting-name')),'Jordan');
  assert.equal(await page.evaluate(()=>document.querySelector('main').scrollWidth <= innerWidth+1),true);
  // The owner: once there's a name, Today never shows a button about it. Settings → Appearance changes it.
  assert.equal(await greeting.getByRole('button').count(),0);
  await page.reload();
  await greeting.getByRole('heading',{name:'Good morning, Jordan.'}).waitFor();
  assert.equal(await greeting.getByRole('button').count(),0);
  await page.goto(root+'#/settings/appearance');
  await page.getByLabel('Greeting name').fill('Sam');
  await page.getByRole('button',{name:'Save name'}).click();
  await page.getByText('Greeting name saved.').waitFor();
  await page.goto(root+'#/');
  await greeting.getByRole('heading',{name:'Good morning, Sam.'}).waitFor();
  await page.goto(root+'#/settings/appearance');
  await page.getByRole('button',{name:'Clear name'}).click();
  await page.goto(root+'#/');
  await greeting.getByRole('heading',{name:'Good morning.'}).waitFor();
  await greeting.getByRole('button',{name:'Not now, don’t ask for my name'}).click();
  await page.reload();
  await greeting.getByRole('heading',{name:'Good morning.'}).waitFor();
  assert.equal(await greeting.getByRole('button').count(),0);
  assert.equal(await page.evaluate(()=>localStorage.getItem('study-forge-today-greeting-name')),null);
});

test('mobile Today leaves breathing room before the greeting, not above its clock', async t => {
  const page = await home(t, 390);
  const title = page.locator('.today-hero h1');
  const greeting = page.locator('.daily-greeting');
  const clock = greeting.locator('time');
  const [headline, panel, time] = await Promise.all([title.boundingBox(), greeting.boundingBox(), clock.boundingBox()]);
  assert.ok(panel.y - headline.y - headline.height >= 12, 'date and greeting card have visible separation');
  assert.ok(time.y - panel.y < 19, 'clock sits closer to the top of its card');
  const add = greeting.getByRole('button', {name:'Add your name'});
  const [one, two] = await Promise.all([add.boundingBox(), greeting.getByRole('button', {name:/^Not now/}).boundingBox()]);
  const box = { x: one.x, width: two.x + two.width - one.x };
  assert.ok(Math.abs(box.x + box.width / 2 - (panel.x + panel.width / 2)) < 2, 'greeting action follows centered default');
  await page.evaluate(() => { document.documentElement.dataset.buttonAlignment = 'left'; });
  const left = await add.boundingBox();
  assert.ok(left.x < box.x - 5, 'greeting action follows the left setting');
  for (const route of ['/learn', '/review']) {
    await page.goto(root + '#' + route);
    const welcome = page.locator('.workspace-home-header');
    const firstCard = page.locator('.workspace-home-card').first();
    await firstCard.waitFor();
    const [headingBox, cardBox] = await Promise.all([welcome.boundingBox(), firstCard.boundingBox()]);
    assert.ok(cardBox.y - headingBox.y - headingBox.height >= 12, route + ' has the same welcome-to-card gap');
  }
});

test('Today’s study cards use one consistently sized action and Courses shows one add label', async t => {
  const page = await home(t, 390);
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const choices = [];
    for (const [card, route, label] of [['today-cards', '/cards', 'Make your first deck'], ['today-practice', '/practice', 'Make your first set'], ['next-up', '/study', 'Open Study']]) {
      const section = page.getByTestId(card);
      const action = section.getByRole('link', { name: label, exact: true });
      assert.equal(await section.locator('a[href="#' + route + '"]').count(), 1);
      assert.equal(await action.evaluate(el => getComputedStyle(el).textDecorationLine), 'none');
      const box = await action.boundingBox();
      const parent = await section.boundingBox();
      assert.ok(box.height >= 44);
      assert.ok(Math.abs((box.x + box.width / 2) - (parent.x + parent.width / 2)) <= 2, 'button centered in card');
      choices.push(box);
    }
    assert.ok(Math.max(...choices.map(b => b.width)) - Math.min(...choices.map(b => b.width)) <= 2, 'study buttons are consistently sized');
  }

  await page.goto(root + '#/courses');
  const add = page.getByRole('button', { name: 'Add a course', exact: true });
  await page.getByTestId('no-courses').getByText('No courses yet.').waitFor();
  assert.equal(await add.count(), 1);
  assert.equal(await add.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.getByLabel('Course name').isVisible(), false);
  await add.click();
  assert.equal(await page.getByTestId('no-courses').count(), 0);
  await page.getByLabel('Course name').fill('Accounting');
  await page.getByRole('button', { name: 'Create course' }).click();
  await page.getByRole('heading', { name: 'Accounting', exact: true }).waitFor();
  await page.goto(root + '#/courses');
  await add.waitFor();
  assert.equal(await add.count(), 1);
  assert.equal(await page.getByRole('heading', { name: 'Add a course', exact: true }).count(), 0);
  assert.equal(await add.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.getByLabel('Course name').isVisible(), false);
  await add.click();
  assert.equal(await add.getAttribute('aria-expanded'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'add-course');
  await page.getByRole('button', { name: 'Close form' }).click();
  assert.equal(await add.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.getByLabel('Course name').isVisible(), false);
  await add.click();
  await page.getByLabel('Course name').fill('Economics');
  await page.getByRole('button', { name: 'Create course' }).click();
  await page.getByRole('heading', { name: 'Economics', exact: true }).waitFor();
  await page.goBack();
  await add.waitFor();
  assert.equal(await add.getAttribute('aria-expanded'), 'false', 'returning to Courses does not reopen the form');
});

test('Today’s clock is larger, centered by default, and follows Appearance settings', async t => {
  const page = await home(t, 320);
  const clock = page.locator('.daily-greeting-time');
  const time = clock.locator('time');
  const panel = page.locator('.daily-greeting');
  const middle = b => b.x + b.width / 2;
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    assert.equal(await clock.evaluate(el => getComputedStyle(el).textAlign), 'center');
    assert.ok(Math.abs(middle(await time.boundingBox()) - middle(await panel.boundingBox())) < 2);
    assert.ok(await clock.evaluate(el => parseFloat(getComputedStyle(el).fontSize)) >= 18);
  }
  const fontSize = () => clock.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  const normal = await fontSize();
  await page.goto(root + '#/settings/appearance');
  const choose = (name, option) => page.getByRole('radiogroup', { name, exact: true }).locator('label.segment').filter({ hasText: new RegExp('^' + option + '$') }).click();
  await choose('Heading alignment', 'Left');
  await choose('Text size', 'Larger');
  await page.goto(root + '#/');
  await clock.waitFor();
  assert.equal(await clock.evaluate(el => getComputedStyle(el).textAlign), 'left');
  assert.ok(await fontSize() > normal);
  assert.ok(await page.locator('.today-hero h1').isVisible(), 'the date still appears separately');
});

test('Today’s weekly workload fits a 320px phone at Larger text size', async t => {
  const page = await home(t, 320);
  await page.goto(root + '#/settings/appearance');
  await page.getByRole('radiogroup', { name: 'Text size', exact: true }).locator('label.segment').filter({ hasText: /^Larger$/ }).click();
  await page.goto(root + '#/');
  const week = page.getByTestId('week-workload');
  await week.getByText('Next 7 days, day by day').click();
  await week.waitFor();
  await page.waitForFunction(() => document.documentElement.dataset.text === 'larger');
  const layout = await week.evaluate(section => {
    const grid = section.querySelector('.week-days').getBoundingClientRect();
    const cards = Array.from(section.querySelectorAll('.week-day'), card => card.getBoundingClientRect());
    const content = document.querySelector('main');
    return {
      count: cards.length,
      cardsFit: cards.filter(card => card.width > 0).every(card => card.left >= grid.left - 1 && card.right <= grid.right + 1),
      overflow: Math.max(document.documentElement.scrollWidth - innerWidth, content.scrollWidth - content.clientWidth),
    };
  });
  assert.equal(layout.count, 7);
  assert.equal(layout.cardsFit, true, 'each day fits in the weekly grid');
  assert.ok(layout.overflow <= 1, 'Today does not scroll horizontally');
  const seeCalendar = week.getByRole('link', { name: 'See calendar', exact: true });
  assert.ok((await seeCalendar.boundingBox()).height >= 44);
  assert.equal(await seeCalendar.evaluate(link => getComputedStyle(link).textDecorationLine), 'none');
});

test('a course and calendar alone create no sample or practice, and Today suggests only same-course questions', async t => {
  const context = await browser.newContext({viewport:{width:390,height:844},timezoneId:'America/New_York',serviceWorkers:'block'});
  t.after(() => context.close());
  await returningStudent(context);
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date('2026-12-08T15:30:00Z'));
  await page.goto(root + '#/study');
  await page.getByRole('heading',{name:'Study',exact:true}).waitFor();
  function records(run) { return page.evaluate(async operation => {
    const db = await new Promise((resolve,reject)=>{ const r=indexedDB.open('study-forge');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error); });
    try {
      if (operation === 'count') {
        return await Promise.all(['lessons','checkpoints','practiceSets','practiceQuestions'].map(name=>new Promise((resolve,reject)=>{
          const r=db.transaction(name).objectStore(name).count();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
        })));
      }
      const time={createdAt:1,updatedAt:1};
      await new Promise((resolve,reject)=>{
        const tx=db.transaction(['courses','plannerItems','calendarEvents','practiceSets','practiceQuestions'],'readwrite');
        tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
        if (operation === 'courses') {
          for (const [id,name] of [['bio','Biology'],['chem','Chemistry']]) tx.objectStore('courses').put({id,name,position:0,color:'#176b72',code:'',term:'',status:'active',statusAt:1,...time});
          tx.objectStore('plannerItems').put({id:'biology-exam',title:'Biology exam',dueDate:'2026-12-09',dueTime:'',courseId:'bio',type:'Exam',
            priority:'Normal',status:'Not Started',estimateHours:null,points:null,earnedPoints:null,categoryId:null,details:'',...time});
          tx.objectStore('calendarEvents').put({id:'imported-meeting',title:'Biology class',kind:'Class',courseId:'bio',startTime:'11:00',endTime:'12:00',
            location:'',date:'2026-12-08',whatToDo:'',priority:'Normal',completed:false,seriesId:'',plannerItemId:null,source:'google',sourceCalendar:'School',hidden:false,...time});
        } else {
          tx.objectStore('practiceSets').put({id:'set-'+operation,courseId:operation,topicId:null,name:operation==='bio'?'Biology questions':'Chemistry questions',...time});
          tx.objectStore('practiceQuestions').put({id:'q-'+operation,setId:'set-'+operation,prompt:'Sample question',kind:'definition',options:[],
            accepted:['Example'],modelAnswer:'Example',correctOption:null,explanation:'',source:'',topic:'',...time});
        }
      });
    } finally { db.close(); }
  }, run); }
  await records('courses');
  await page.goto(root + '#/study?course=bio');
  await page.getByText(/No saved lessons in this selection yet/).waitFor();
  assert.equal(await page.getByRole('button',{name:'Add example lesson'}).count(),0);
  await page.goto(root + '#/study');
  assert.equal(await page.getByRole('heading',{name:'Optional Study Forge example'}).count(),0);
  assert.deepEqual(await records('count'), [0,0,0,0]);
  await page.goto(root + '#/practice');
  await page.getByText(/No practice sets yet/).waitFor();
  assert.equal(await page.getByTestId('prep-link').count(),0);
  await records('chem');
  await page.goto(root + '#/');
  await page.getByRole('link',{name:'Study for: Biology exam',exact:true}).waitFor();
  await records('bio');
  await page.reload();
  const action=page.getByRole('link',{name:'Start studying: Practice for Biology exam',exact:true});
  assert.equal(await action.getAttribute('href'),'#/practice?course=bio');
  await action.click();
  await page.getByRole('link',{name:'Biology questions',exact:true}).waitFor();
  assert.equal(await page.getByRole('link',{name:'Chemistry questions',exact:true}).count(),0);
  await page.goto(root + '#/help');
  assert.equal(await page.getByRole('link',{name:'Open an optional Study example'}).count(),0);
  await page.goto(new URL('#/study?examples=1', page.url()).href);
  await page.getByRole('button',{name:'Add example lesson',exact:true}).click();
  await page.getByText('This lesson was not generated from your class materials.',{exact:true}).waitFor();
  assert.deepEqual(await records('count'), [1,2,2,2]);
});
test('work shows its suggested study time, and planned days are kept with the synced settings', async t => {
  const page = await home(t,1280);
  const work = page.getByTestId('daily-home').getByRole('region',{name:'Work to do'});
  await work.getByRole('listitem').filter({hasText:'History paper'}).getByText(/^Suggested study time: /).waitFor();
  await work.getByLabel('Work day for History paper').selectOption('2026-12-09');
  await page.waitForFunction(() => new Promise(resolve => { const request=indexedDB.open('study-forge');request.onsuccess=()=>{const db=request.result;const read=db.transaction('settings').objectStore('settings').get('plans');read.onsuccess=()=>{db.close();resolve(read.result?.value.workDays.paper==='2026-12-09');};};}));
});
test('the first screen says what each school level changes, and the tour ends at the Academy', async t => {
  const context = await browser.newContext({viewport:{width:375,height:800},serviceWorkers:'block'});
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto(root + '#/');
  await page.getByRole('radio',{name:/Elementary/}).check();
  const changes = page.getByTestId('level-changes');
  await changes.getByText('Your work stays on this device, with no account').waitFor();
  await page.getByRole('radio',{name:/College/}).check();
  await changes.getByText('Timed practice exams in Exam Hall').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
  await page.screenshot({path:'../welcome-phone.png'});
  const returning = await browser.newContext({viewport:{width:375,height:800},serviceWorkers:'block'});
  t.after(() => returning.close());
  await returningStudent(returning);
  const tour = await returning.newPage();
  await tour.goto(root + '#/');
  await tour.getByRole('button',{name:'New here? Take the short tour'}).click();
  const card = tour.getByTestId('tour-card');
  await card.waitFor();
  // The courses step waits for a real course; one saved here stands in for typing it.
  await tour.evaluate(() => new Promise((resolve,reject) => { const request=indexedDB.open('study-forge');request.onerror=()=>reject(request.error);request.onsuccess=()=>{const db=request.result;const tx=db.transaction('courses','readwrite');tx.objectStore('courses').put({id:'c1',name:'Biology',createdAt:1,updatedAt:1});tx.oncomplete=()=>{db.close();resolve();};};}));
  const finish = card.getByRole('button',{name:'Learn more in the Academy'});
  for (let i=0;i<12 && !(await finish.count());i++) await card.getByRole('button',{name:/^(Start|Next)$/}).click();
  await finish.click();
  await tour.waitForURL('**/#/help');
  await card.waitFor({state:'detached'});
});
