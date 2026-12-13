const assert = require('node:assert/strict');
const { test, before, after, afterEach } = require('node:test');
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const returningStudent = require('./returningStudent.cjs');

const port = Number(process.env.SF_JOINED_TOOLS_PORT || 4588);
const base = `http://localhost:${port}/`;
let server, browser, context, page;
before(async () => {
  server = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort',
    ...(process.env.SF_JOINED_TOOLS_DIST ? ['--outDir', process.env.SF_JOINED_TOOLS_DIST] : [])], { stdio: 'ignore', detached: true });
  for (let i = 0; i < 75; i++) {
    try { if ((await fetch(base)).ok) break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 120));
  }
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: { width: 360, height: 800 }, serviceWorkers: 'block' });
  await returningStudent(context);
  page = await context.newPage();
  page.setDefaultTimeout(12000);
  await page.goto(base + '#/courses');
  await page.getByRole('heading', { name: 'Courses', exact: true }).waitFor();
  await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('study-forge');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const now = 1;
      const course = (id, name, position) => ({ id, name, position, color: '#176b72', code: '', term: '', status:'active', statusAt: now, createdAt: now, updatedAt: now });
      const tables = {
        courses: [course('bio', 'Biology', 0), course('chem', 'Chemistry', 1)],
        topics: [{ id: 'cells', courseId: 'bio', name: 'Cells', heading: '', position: 0, status: 'active', statusAt: now, createdAt: now, updatedAt: now }],
        decks: [['bio-deck','bio','Biology cards'],['chem-deck','chem','Chemistry cards'],['loose-deck',null,'Unfiled cards']].map(([id,courseId,name]) => ({id,courseId,name,topicId:null,createdAt:now,updatedAt:now})),
        cards: [['bio-card','bio-deck','Biology card prompt'],['chem-card','chem-deck','Chemistry card prompt'],['loose-card','loose-deck','Unfiled card prompt']].map(([id,deckId,front]) => ({id,deckId,front,back:'Answer',createdAt:now,updatedAt:now})),
        practiceSets: [['bio-set','bio','Biology set'],['chem-set','chem','Chemistry set']].map(([id,courseId,name]) => ({id,courseId,name,topicId:null,createdAt:now,updatedAt:now})),
        practiceQuestions: [['bio-question','bio-set','Biology question'],['chem-question','chem-set','Chemistry question']].map(([id,setId,prompt]) => ({id,setId,prompt,kind:'definition',options:[],accepted:['Answer'],modelAnswer:'Answer',correctOption:null,explanation:'',source:'',topic:'Shared name',createdAt:now,updatedAt:now})),
        practiceAttempts: [['bio-attempt','bio-question','bio-set'],['chem-attempt','chem-question','chem-set']].map(([id,questionId,setId]) => ({id,questionId,setId,result:'wrong',answer:'Wrong',at:now,sessionId:'synthetic',updatedAt:now})),
        lessons: [['bio-lesson','bio','Biology lesson'],['chem-lesson','chem','Chemistry lesson']].map(([id,courseId,title]) => ({id,courseId,title,topicId:null,label:'Lesson',createdAt:now,updatedAt:now})),
      };
      const tx = open.result.transaction(Object.keys(tables), 'readwrite');
      for (const [key, rows] of Object.entries(tables)) for (const row of rows) tx.objectStore(key).put(row);
      tx.oncomplete = () => { open.result.close(); resolve(); };
      tx.onerror = () => { open.result.close(); reject(tx.error); };
    };
  }));
});
after(async () => {
  await browser?.close();
  if (server?.pid) try { process.kill(-server.pid); } catch {}
});

afterEach(async () => {
  if (page && await page.locator('dialog[open]').count()) await page.keyboard.press('Escape');
});

test('course quick links and Add work with the course you are looking at on a phone', async () => {
  await page.goto(base + '#/courses/bio');
  await page.getByRole('heading', { name: 'Biology', level: 1 }).waitFor();
  const sections = page.getByRole('navigation', { name: /In this/ });
  await sections.getByRole('button', { name: 'Files', exact: true }).click();
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'course-files');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Add to Study Forge' });
  const plan = dialog.getByRole('region', { name: 'Plan', exact: true });
  await plan.waitFor();
  const capture = dialog.getByRole('region', { name: 'Capture', exact: true });
  const file = capture.getByRole('button', { name: /^File/ });
  const link = capture.getByRole('button', { name: /^Link/ });
  const [first, second] = await Promise.all([file.boundingBox(), link.boundingBox()]);
  assert.ok(first && second && first.y === second.y && first.height >= 44 && second.height >= 44,
    'related actions share a compact row without shrinking their tap targets');
  await page.waitForFunction(() => document.querySelector('.add-place select')?.value === 'bio');
  await dialog.getByLabel('Topic', { exact: true }).selectOption('cells');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('.add-place select:nth-of-type(1)')?.value === 'bio'
    && [...document.querySelectorAll('.add-place select')][1]?.value === 'cells');
  await plan.getByRole('button', { name: /^Assignment/ }).click();
  await page.waitForFunction(() => location.hash.includes('/planner/new?course=bio'));
  assert.equal(await page.getByRole('dialog', { name: 'Add to Study Forge' }).count(), 0);
  await page.goto(base + '#/calendar?course=bio');
  await page.getByRole('link', { name: 'Add to calendar', exact: true }).click();
  await page.waitForFunction(() => location.hash.includes('/calendar/event/new?') && location.hash.includes('course=bio'));
});

test('the same course scope carries from its workspace to flashcards, practice, and guided study', async () => {
  await page.goto(base + '#/courses/bio');
  const shortcuts = page.getByRole('region', { name: 'Learn and review', exact: true });
  await shortcuts.waitFor();
  assert.deepEqual(await shortcuts.getByRole('link').allTextContents(), ['Study and saved lessons', 'Flashcards', 'Practice', 'Calendar', 'Offline study packs']);
  assert.ok(await shortcuts.getByRole('link').evaluateAll(links => links.every(link =>
    getComputedStyle(link).textDecorationLine === 'none' && link.getBoundingClientRect().height >= 44)));
  assert.equal(await shortcuts.getByRole('link', { name: 'Calendar', exact: true }).getAttribute('href'), '#/calendar?course=bio');
  await page.getByRole('region', { name: 'Learn and review', exact: true }).getByRole('link', { name: 'Flashcards', exact: true }).click();
  await page.getByRole('link', { name: 'Biology cards', exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Chemistry cards', exact: true }).count(), 0);
  const review = page.getByTestId('review-all');
  await review.waitFor();
  assert.equal(await review.textContent(), 'Review 1 card due');
  await review.click();
  await page.getByText('Biology card prompt', { exact: true }).waitFor();
  await page.goBack();
  await page.getByLabel('Show', { exact: true }).selectOption('none');
  await page.getByTestId('review-all').click();
  await page.getByText('Unfiled card prompt', { exact: true }).waitFor();

  await page.goto(base + '#/courses/bio');
  await page.getByRole('region', { name: 'Learn and review', exact: true }).getByRole('link', { name: 'Practice', exact: true }).click();
  await page.getByRole('link', { name: 'Biology set', exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Chemistry set', exact: true }).count(), 0);
  assert.equal(await page.getByTestId('practice-mistakes').locator('b').textContent(), '1');
  await page.getByRole('link', { name: 'Review 1 mistake' }).click();
  await page.getByRole('heading', { name: 'Biology question' }).waitFor();

  await page.goto(base + '#/courses/bio');
  await page.getByRole('link', { name: 'Study and saved lessons', exact: true }).click();
  await page.getByRole('link', { name: 'Biology lesson', exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Chemistry lesson', exact: true }).count(), 0);
  await page.getByLabel('Show study lessons').selectOption('');
  await page.getByRole('link', { name: 'Chemistry lesson', exact: true }).waitFor();
});

test('switching between review tabs preserves a selected course', async () => {
  await page.goto(base + '#/cards?course=bio');
  const modes = page.getByRole('navigation', { name: 'Review tools' });
  await modes.getByRole('link', { name: 'Practice', exact: true }).click();
  await page.getByRole('link', { name: 'Biology set', exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Chemistry set', exact: true }).count(), 0);
  await modes.getByRole('link', { name: 'Exam Hall', exact: true }).click();
  await page.getByRole('heading', { name: 'Exam Hall', exact: true }).waitFor();
  assert.equal(await page.getByLabel('Course', { exact: true }).inputValue(), 'bio');
  await modes.getByRole('link', { name: 'Flashcards', exact: true }).click();
  await page.getByRole('link', { name: 'Biology cards', exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Chemistry cards', exact: true }).count(), 0);
});

test('games and combining respect the current course and let you deliberately widen the filter', async () => {
  await page.goto(base + '#/cards?course=bio');
  await page.getByRole('navigation', { name: 'Review tools' }).getByRole('link', { name: 'Games', exact: true }).click();
  await page.getByRole('heading', { name: 'Typed recall' }).waitFor();
  const picker = page.getByLabel('Flashcard deck');
  await picker.locator('option').filter({ hasText: 'Biology cards' }).waitFor({ state: 'attached' });
  assert.equal(await picker.locator('option').filter({ hasText: 'Chemistry cards' }).count(), 0);
  await page.getByRole('link', { name: 'Matching game' }).click();
  await picker.locator('option').filter({ hasText: 'Biology cards' }).waitFor({ state: 'attached' });
  assert.equal(await picker.locator('option').filter({ hasText: 'Chemistry cards' }).count(), 0);
  await page.getByRole('link', { name: 'Show all decks' }).click();
  await picker.locator('option').filter({ hasText: 'Chemistry cards' }).waitFor({ state: 'attached' });

  await page.goto(base + '#/practice?course=bio');
  await page.getByRole('link', { name: 'Combine practice sets' }).click();
  await page.getByRole('checkbox', { name: 'Biology set', exact: true }).check();
  assert.equal(await page.getByRole('checkbox', { name: 'Chemistry set', exact: true }).count(), 0);
  await page.getByLabel('Show', { exact: true }).selectOption('');
  await page.getByRole('checkbox', { name: 'Chemistry set', exact: true }).waitFor();
  assert.equal(await page.getByRole('checkbox', { name: 'Biology set', exact: true }).isChecked(), true);
  await page.getByRole('link', { name: 'Back to Practice' }).click();
  await page.getByRole('link', { name: 'Biology set', exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Chemistry set', exact: true }).count(), 0);
});

test('Review creates material for the current study mode and selected course', async () => {
  for (const [route, output] of [['cards', 'Flashcards'], ['practice', 'Practice quiz'], ['exams', 'Timed practice test']]) {
    await page.goto(base + '#/' + route + '?course=bio');
    await page.getByRole('link', { name: 'Create from study materials', exact: true }).click();
    await page.getByRole('heading', { name: 'Create from study materials', exact: true }).waitFor();
    assert.equal(await page.getByRole('combobox', { name: 'What do you want to make?' }).locator('option:checked').innerText(), output);
    assert.match(page.url(), /course=bio/);
  }
});

test('Library filing view only shows unfiled items, and moving one keeps the original file', async () => {
  await page.goto(base + '#/library');
  const fileName = 'Needs filing sample.txt';
  await page.getByTestId('file-input').first().setInputFiles({ name: fileName, mimeType: 'text/plain', buffer: Buffer.from('A small new resource to sort') });
  await page.locator('.save-panel li', { hasText: fileName }).getByText('Saved', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Clear finished' }).click();
  await page.getByRole('button', { name: 'Needs filing', exact: true }).click();
  const bucket = page.getByTestId('library-unfiled');
  await bucket.getByRole('link', { name: fileName }).waitFor();
  await page.reload();
  await bucket.getByRole('checkbox', { name: 'Select ' + fileName }).check();
  const toolbar = page.getByRole('region', { name: 'Act on several at once' });
  await toolbar.getByLabel('Move to course').selectOption('bio');
  await toolbar.getByRole('button', { name: 'Move', exact: true }).click();
  await bucket.getByText('Nothing needs filing right now.').waitFor();
  await page.getByRole('button', { name: 'Everything', exact: true }).click();
  const stillHere = page.getByRole('link', { name: fileName });
  await stillHere.waitFor();
  assert.match(await stillHere.locator('xpath=..').innerText(), /Biology/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
});

test('Planner filters and Calendar’s selected day remain in place on reload', async () => {
  await page.goto(base + '#/planner/new?course=bio');
  await page.getByLabel('Name', { exact: true }).fill('Biology outline');
  await page.getByRole('button', { name: 'Save item' }).click();
  await page.getByRole('heading', { name: 'Planner', level: 1 }).waitFor();
  await page.goto(base + '#/planner/new?course=chem');
  await page.getByLabel('Name', { exact: true }).fill('Chemistry outline');
  await page.getByRole('button', { name: 'Save item' }).click();
  await page.getByRole('heading', { name: 'Planner', level: 1 }).waitFor();
  // On a phone the filters fold away until asked for.
  await page.getByRole('button', { name: 'Filter and sort', exact: true }).click();
  await page.getByRole('combobox', { name: 'Course', exact: true }).selectOption('bio');
  await page.getByTestId('show-filter').selectOption('todo');
  await page.reload();
  await page.getByRole('link', { name: 'Biology outline', exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Chemistry outline', exact: true }).count(), 0);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByRole('link', { name: 'Chemistry outline', exact: true }).waitFor();

  await page.goto(base + '#/calendar?view=plan&course=bio&day=2027-02-14');
  const chosen = page.getByTestId('selected-day');
  await chosen.getByRole('heading', { name: /February 14/ }).waitFor();
  const grid = page.getByRole('grid', { name: 'February 2027' });
  assert.equal(await grid.locator('[tabindex="0"]').count(), 1, 'the month has one keyboard tab stop');
  await grid.locator('[data-date="2027-02-14"]').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-date')), '2027-02-15');
  assert.equal(await grid.locator('[data-date="2027-02-14"]').getAttribute('aria-selected'), 'true');
  await page.keyboard.press('Enter');
  await chosen.getByRole('heading', { name: /February 15/ }).waitFor();
  await page.reload();
  await chosen.getByRole('heading', { name: /February 15/ }).waitFor();
  assert.match(await chosen.getByRole('link', { name: 'Add here' }).getAttribute('href'), /date=2027-02-15&course=bio/);
});

test('keyboard Search opens the real Search field, without taking over a dialog or while editing', async () => {
  const shortcut = process.platform === 'darwin' ? 'Meta+k' : 'Control+k';
  await page.setViewportSize({ width: 1100, height: 820 });
  await page.goto(base + '#/library');
  await page.getByRole('link', { name: 'Search', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.keyboard.press(shortcut);
  await page.getByRole('dialog', { name: 'Add to Study Forge' }).waitFor();
  await page.keyboard.press('Escape');
  await page.keyboard.press(shortcut);
  await page.waitForFunction(() => document.activeElement?.id === 'study-forge-search-input');
  await page.goto(base + '#/planner/new?course=bio');
  await page.getByLabel('Name', { exact: true }).fill('Unsaved assignment');
  await page.keyboard.press(shortcut);
  assert.ok(page.url().includes('#/planner/new'));
  assert.equal(await page.getByLabel('Name', { exact: true }).inputValue(), 'Unsaved assignment');
});

test('the 25-minute Today preview follows priority, shows omissions, and does not write records on a phone', async () => {
  const context = await browser.newContext({ viewport: { width: 360, height: 700 }, serviceWorkers: 'block' });
  try {
    await returningStudent(context);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    await page.clock.setFixedTime(new Date('2026-11-04T14:30:00-05:00'));
    await page.goto(base + '#/planner');
    await page.getByRole('heading', { name: 'Planner', exact: true }).waitFor();
    await page.evaluate(() => new Promise((resolve, reject) => {
      localStorage.setItem('study-forge-priority-mode', 'due');
      localStorage.setItem('study-forge-priority-pinned', JSON.stringify(['long', 'warmup']));
      const req = indexedDB.open('study-forge');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(['plannerItems'], 'readwrite');
        const map = [
          ['long', 'Long essay', 1, '2026-11-05'],
          ['unknown', 'No duration yet', null, '2026-11-04'],
          ['review', 'Brief review', .25, '2026-11-05'],
          ['warmup', 'Warmup', 5/60, '2026-11-09'],
          ['next', 'Estimate will not fit', 10/60, '2026-11-06'],
          ['quick', 'Quick note', 5/60, '2026-11-07'],
          ['done', 'Completed test fixture', 1/60, '2026-11-04', 'Completed'],
          ['hidden', 'Hidden test fixture', 1/60, '2026-11-04', 'Not Started', true],
        ];
        for (const [id, title, estimateHours, dueDate, status = 'Not Started', hiddenFromList = false] of map) tx.objectStore('plannerItems').put({
          id, title, estimateHours, dueDate, status, hiddenFromList, type: 'Assignment', courseId: null, dueTime: '', priority: 'Normal', points: null, earnedPoints: null, categoryId: null, details: '', createdAt: 1, updatedAt: 1,
        });
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => reject(tx.error);
      };
    }));
    const records = () => page.evaluate(() => new Promise((resolve, reject) => {
      const req = indexedDB.open('study-forge');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(['plannerItems','calendarEvents']);
        const p = tx.objectStore('plannerItems').getAll(), c = tx.objectStore('calendarEvents').getAll();
        tx.oncomplete = () => { db.close(); resolve([p.result, c.result]); };
      };
    }));
    const before = await records();
    await page.goto(base);
    await page.getByRole('heading', { name: /^Today:/ }).waitFor();
    const card = page.getByTestId('time-budget-plan');
    await card.getByText('What fits in my study time?', { exact: true }).click();
    assert.equal(await card.getByRole('textbox', { name: 'Minutes available' }).inputValue(), '25');
    await card.getByRole('button', { name: 'Preview plan' }).click();
    assert.match(await card.getByRole('status').innerText(), /25 of 25 minutes planned · 0 minutes unallocated/);
    const fits = card.getByRole('region', { name: 'Fits this session (3)' });
    assert.deepEqual(await fits.getByRole('link').allTextContents(), ['Warmup','Brief review','Quick note']);
    const later = card.getByRole('region', { name: 'Left for later (3)' });
    assert.deepEqual(await later.getByRole('link').allTextContents(), ['Long essay','No duration yet','Estimate will not fit']);
    assert.match(await later.innerText(), /longer than this session/);
    assert.match(await later.innerText(), /Needs a time estimate/);
    assert.match(await later.innerText(), /only 5 min left when considered/);
    assert.equal(await page.evaluate(() => { const m = document.querySelector('main'); return m.scrollWidth <= m.clientWidth; }), true);
    await card.getByRole('textbox', { name: 'Minutes available' }).fill('0');
    await card.getByRole('button', { name: 'Preview plan' }).click();
    await card.getByRole('alert').getByText(/whole number/).waitFor();
    await card.getByRole('textbox', { name: 'Minutes available' }).fill('1');
    await card.getByRole('button', { name: 'Preview plan' }).click();
    assert.match(await card.getByRole('status').innerText(), /0 of 1 minutes planned/);
    assert.equal(await card.getByRole('region', { name: 'Fits this session (0)' }).getByRole('link').count(), 0);
    assert.deepEqual(await records(), before);
  } finally {
    await context.close();
  }
});

test('on a narrow phone the file save panel stays compact and can be collapsed without losing its list', async () => {
  await page.setViewportSize({ width: 320, height: 650 });
  await page.goto(base + '#/library');
  await page.getByTestId('file-input').first().setInputFiles(Array.from({ length: 5 }, (_, index) => ({
    name: `Save panel example ${index}.txt`, mimeType: 'text/plain', buffer: Buffer.from(`Example ${index}`),
  })));
  const panel = page.getByRole('region', { name: 'Files being saved' });
  await panel.getByRole('heading', { name: 'File saves finished' }).waitFor();
  assert.ok((await panel.boundingBox()).height <= 650 * .34 + 1);
  await panel.getByRole('button', { name: 'Hide details' }).click();
  assert.equal(await panel.getByRole('link', { name: 'Open', exact: true }).count(), 0);
  await panel.getByRole('status').getByText('5 of 5 saved', { exact: true }).waitFor();
  await panel.getByRole('button', { name: 'Show details' }).click();
  assert.equal(await panel.getByRole('link', { name: 'Open', exact: true }).count(), 5);
  await panel.getByRole('button', { name: 'Clear finished' }).click();
  await panel.waitFor({ state: 'detached' });
  assert.equal(await page.getByRole('link', { name: 'Save panel example 0.txt', exact: true }).count(), 1);
  await page.setViewportSize({ width: 360, height: 800 });
});
