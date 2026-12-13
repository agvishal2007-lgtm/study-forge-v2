const { revealCourseForm } = require('./workspace-navigation.cjs');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const url = 'http://localhost:4268/';
let server;
let browser;
let page;
const errors = [];

before(async () => {
  server = spawn('npx', ['vite', 'preview', '--port', '4268', '--strictPort'], { stdio: 'ignore', detached: true });
  for (let attempt = 0; attempt < 100; attempt++) {
    try { if ((await fetch(url)).ok) break; } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await returningStudent(context);
  page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', (error) => errors.push(error.message));
});

after(async () => {
  await browser?.close();
  if (server?.pid) process.kill(-server.pid, 'SIGTERM');
  assert.deepEqual(errors, []);
});

test('syllabus preview skips duplicates and invalid dates before saving course work', async () => {
  await page.goto(url + '#/courses');
  await revealCourseForm(page);
  await page.getByLabel('Course name').fill('History workshop');
  await page.getByRole('button', { name: 'Create course' }).click();
  await page.getByRole('link', { name: 'All assignments and exams' }).click();
  const panel = page.getByTestId('syllabus-import');
  await panel.getByText('Upload Syllabus', { exact: true }).click();
  assert.equal(await panel.getByLabel('Save to course').locator('option:checked').innerText(), 'History workshop');
  await panel.getByText('Review or paste dates').click();
  await panel.getByLabel('Year for dates without one').fill('2028');
  await panel.getByRole('textbox', { name: 'List of deadlines to import' }).fill(
    'Midterm exam — Feb 29\nUnit quiz — Feb 30\nMidterm exam — 2028-02-29',
  );
  await panel.getByText('Midterm exam · 2028-02-29 · Exam').waitFor();
  await panel.locator('.bulk-skipped summary').click();
  await panel.getByText('Unit quiz — Feb 30', { exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Midterm exam', exact: true }).count(), 0);
  await panel.getByRole('button', { name: 'Add this deadline' }).click();
  await panel.getByText('Added 1 deadline.').waitFor();
  await page.getByRole('link', { name: 'Midterm exam', exact: true }).waitFor();

  await panel.locator('input[type=file]').setInputFiles({
    name: 'deadlines.csv', mimeType: 'text/csv', buffer: Buffer.from('Title,Date,Points\nFinal exam,2028-05-03,100\nMidterm exam,2028-02-29,100'),
  });
  await panel.getByText('Final exam · 2028-05-03 · Exam · 100 points').waitFor();
  await panel.getByRole('link', { name: 'History workshop Files' }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Final exam', exact: true }).count(), 0, 'an upload must not add dates without review');
  await panel.getByRole('button', { name: 'Add this deadline' }).click();
  await page.getByRole('link', { name: 'Final exam', exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Midterm exam', exact: true }).count(), 1);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), true);
});

test('a syllabus without dates is still filed under the selected course and reopenable', async () => {
  await page.goto(url + '#/courses');
  await page.getByRole('link', { name: /History workshop/ }).first().click();
  const courseUrl = page.url();
  await page.getByRole('link', { name: 'Upload Syllabus', exact: true }).click();
  const panel = page.getByTestId('syllabus-import');
  const original = 'Course policies and reading list only. No dates yet.';
  const upload = { name: 'course-policies.txt', mimeType: 'text/plain', buffer: Buffer.from(original) };
  for (let attempt = 0; attempt < 2; attempt++) {
    await panel.getByLabel('Syllabus file').setInputFiles(upload);
    await panel.getByText('No new dates found yet.').waitFor();
    await panel.getByRole('link', { name: 'course-policies.txt' }).waitFor();
    await panel.getByText('Looking for dates…', { exact: true }).waitFor({ state: 'hidden' });
  }
  assert.equal(await panel.getByRole('button', { name: 'Add deadlines', exact: true }).isEnabled(), false);
  await page.goto(courseUrl);
  await page.getByRole('link', { name: 'deadlines.csv', exact: true }).waitFor();
  const saved = page.getByRole('link', { name: 'course-policies.txt', exact: true });
  await saved.waitFor();
  assert.equal(await saved.count(), 1);
  await saved.click();
  await page.getByText(original, { exact: true }).waitFor();
  await page.goto(url + '#/courses');
  await revealCourseForm(page);
  await page.getByLabel('Course name').fill('Unrelated class');
  await page.getByRole('button', { name: 'Create course' }).click();
  await page.getByRole('heading', { name: 'Unrelated class', exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'course-policies.txt', exact: true }).count(), 0);
  await page.goto(url + '#/planner?course=' + courseUrl.split('/').at(-1));
  await page.getByRole('link', { name: 'Midterm exam', exact: true }).waitFor();
});

test('grade calculator uses saved Planner points and shows impossible targets', async () => {
  await page.getByRole('link', { name: 'Midterm exam', exact: true }).click();
  await page.getByLabel('Points it is worth (optional)').fill('100');
  await page.getByLabel('Marks you got (optional)').fill('80');
  await page.getByRole('button', { name: 'Save item' }).click();
  await page.getByRole('heading', { name: 'Planner', exact: true }).waitFor();
  await page.goto(url + '#/courses');
  await page.getByRole('link', { name: /History workshop/ }).first().click();
  const panel = page.getByTestId('grade-calculator');
  await panel.locator('summary').click();
  await panel.getByText('You need', { exact: false }).waitFor();
  assert.match(await panel.getByRole('status').innerText(), /need 100% on this exam/);
  await panel.getByLabel('Target course grade (%)').fill('95');
  assert.match(await panel.getByRole('status').innerText(), /out of reach.*about 90%/);
});

test('weighted target math uses exact ratios, preserves zero marks, and rejects missing inputs', async () => {
  const { targetExamScore } = await import('../src/data/gradeRules.ts');
  const groups = [{ id: 'exams', weight: 60 }, { id: 'homework', weight: 40 }];
  const items = [
    { id: 'final', categoryId: 'exams', type: 'Exam', points: 200, earnedPoints: null },
    { id: 'midterm', categoryId: 'exams', points: 100, earnedPoints: 80 },
    { id: 'home1', categoryId: 'homework', points: 20, earnedPoints: 0 },
    { id: 'home2', categoryId: 'homework', points: 80, earnedPoints: null },
  ];
  assert.deepEqual(targetExamScore(groups, items, 'final', 72, 75), { required: 80, maxGrade: 80, finalShare: 40 });
  assert.equal(targetExamScore(groups, items, 'final', 72.01, 75).required, 80.1);
  assert.match(targetExamScore(groups, [{ ...items[0], points: null }, ...items.slice(1)], 'final', 72, 75).problem, /possible points/);
  assert.match(targetExamScore([groups[0]], items, 'final', 72, 75).problem, /100%/);
});

test('one draft checker quotes the student’s text and clears it when leaving', async () => {
  // The old second checker's address opens the one that stayed.
  await page.goto(url + '#/notes/draft-review');
  await page.waitForURL(/planner\/rubric-review/);
  await page.getByLabel('Paste your draft').fill('Studies show that the campus library is busier on Fridays. Reading plays an important role for students.');
  await page.getByRole('button', { name: 'Get writing suggestions' }).click();
  await page.locator('q').filter({ hasText: 'Studies show that the campus library is busier on Fridays.' }).waitFor();
  await page.getByText('Check the source for this claim', { exact: true }).waitFor();
  await page.getByText('Make this claim specific', { exact: true }).waitFor();
  await page.getByRole('link', { name: 'Back to Planner' }).click();
  await page.getByRole('link', { name: 'Review a draft' }).click();
  assert.equal(await page.getByLabel('Paste your draft').inputValue(), '');
});

test('search suggests matching saved titles and fills the search box', async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(url + '#/search');
  const field = page.getByRole('searchbox');
  await field.fill('final ex');
  await page.getByRole('button', { name: 'Final exam', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#study-forge-search-input')?.value === 'Final exam');
  await page.getByTestId('search-Planner').getByRole('link', { name: 'Final exam', exact: true }).waitFor();
});

test('Calendar previews a PDF and a CSV before adding class meetings', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  const source = await page.context().newPage();
  await source.setContent('<p>HIS 110 - World History</p><p>TuTh 9:30 AM - 10:50 AM Forcina Hall 204</p>');
  const pdf = await source.pdf();
  await source.close();

  await page.goto(url + '#/calendar/schedule');
  const input = page.getByLabel('Choose a schedule file');
  await input.setInputFiles({ name: 'class-schedule.pdf', mimeType: 'application/pdf', buffer: pdf });
  const row = page.getByTestId('schedule-row');
  await row.waitFor();
  assert.equal(await row.getByLabel('Name').inputValue(), 'HIS 110 World History');
  assert.equal(await row.getByLabel('Starts').inputValue(), '09:30');
  assert.equal(await row.getByLabel('Place').inputValue(), 'Forcina Hall 204');
  assert.equal(await page.getByTestId('schedule-saved').count(), 0);

  await input.setInputFiles({
    name: 'class-schedule.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Title,Days,Start,End,Place\nMAT 127 Calculus,MWF,1:00 PM,1:50 PM,Science 101'),
  });
  const review = page.getByRole('region', { name: 'Review your schedule' });
  await review.getByText('Source: class-schedule.csv', { exact: true }).waitFor();
  assert.equal(await page.getByTestId('schedule-saved').count(), 0, 'CSV upload must wait for review before saving');
  assert.equal(await row.getByLabel('Name').inputValue(), 'MAT 127 Calculus');
  assert.equal(await row.getByLabel('Starts').inputValue(), '13:00');
  assert.equal(await row.getByLabel('Ends').inputValue(), '13:50');
  assert.equal(await row.getByLabel('Wed').isChecked(), true);
  await page.getByLabel('First day of classes').fill('2028-03-01');
  await page.getByLabel('Last day of classes').fill('2028-03-03');
  await page.getByLabel('Which semester are these courses for?').selectOption('none');
  await page.getByRole('button', { name: 'Save 1 class' }).click();
  await page.getByTestId('schedule-saved').getByText(/Saved 1 class with 2 meetings/).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), true);
});

test('bibliography entries place authors, dates, titles, and links according to the selected style', async () => {
  const { buildCitation } = await import('../src/data/citationRules.ts');
  const fields = {
    title: 'How Cities Grow', authors: 'Mills, Adina Rae\nRivera, Luis', publication: '2025',
    edition: '2nd ed.', publisher: 'Campus Press', site: '', url: '', accessed: '',
  };
  const text = (style, source, input) => buildCitation(style, source, input).parts.map((part) => part.text).join('').trim();
  assert.equal(text('apa', 'book', fields), 'Mills, A. R., & Rivera, L. (2025). How Cities Grow (2nd ed.). Campus Press.');
  assert.equal(text('mla', 'book', fields), 'Mills, Adina Rae, and Luis Rivera. How Cities Grow. 2nd ed., Campus Press, 2025.');
  assert.equal(text('chicago', 'book', fields), 'Mills, Adina Rae, and Luis Rivera. How Cities Grow. 2nd ed. Campus Press, 2025.');
  const web = { ...fields, title: 'Bus schedules', authors: 'City Transit', publication: '', site: 'City Transit', url: 'https://example.org/bus', accessed: '2026-10-15', publisher: '' };
  assert.equal(text('apa', 'web', web), 'City Transit. (n.d.). Bus schedules. Retrieved October 15, 2026, from https://example.org/bus');
  assert.equal(text('mla', 'web', web), '“Bus schedules.” City Transit, example.org/bus. Accessed 15 Oct. 2026.');
  assert.equal(text('chicago', 'web', web), 'City Transit. “Bus schedules.” Accessed October 15, 2026. https://example.org/bus.');
  assert.match(buildCitation('chicago', 'web', { ...web, accessed: '' }).problem, /date you accessed/);
  assert.match(buildCitation('apa', 'web', { ...web, publication: '2025-02-29' }).problem, /publication date/);
});

test('citation generator shows italic titles and offers a copy button on a phone', async () => {
  await page.goto(url + '#/notes');
  await page.getByRole('link', { name: 'Citation generator' }).click();
  await page.getByLabel('Title', { exact: true }).fill('How cities grow');
  await page.getByLabel('Authors (if listed)').fill('Mills, Adina Rae');
  await page.getByLabel('Publication year').fill('2025');
  await page.getByLabel('Publisher', { exact: true }).fill('Campus Press');
  await page.getByRole('button', { name: 'Generate citation' }).click();
  const preview = page.getByRole('region', { name: 'Citation preview' });
  assert.equal(await preview.locator('em').innerText(), 'How cities grow');
  assert.match(await preview.innerText(), /Mills, A\. R\. \(2025\)\. How cities grow\. Campus Press\./);
  await page.getByRole('button', { name: 'Copy citation' }).click();
  await preview.getByRole('status').waitFor();
  await page.getByLabel('Citation style').selectOption('mla');
  await preview.getByRole('heading', { name: 'Works Cited entry' }).waitFor();
});

test('saved citations stay in their named assignment or class list after a reload', async () => {
  await page.goto(url + '#/notes/citations');
  const panel = page.getByTestId('citation-lists');
  await panel.locator('summary').click();
  await panel.getByLabel('New list name').fill('History — Final paper');
  await panel.getByRole('button', { name: 'Create list' }).click();
  await panel.getByText('List created.').waitFor();
  await page.getByLabel('Title', { exact: true }).fill('How cities grow');
  await page.getByLabel('Authors (if listed)').fill('Mills, Adina Rae');
  await page.getByLabel('Publication year').fill('2025');
  await page.getByLabel('Publisher', { exact: true }).fill('Campus Press');
  await page.getByRole('button', { name: 'Generate citation' }).click();
  const saveHistory = page.getByRole('button', { name: 'Save to History — Final paper' });
  await saveHistory.click();
  await page.getByText('Saved to History — Final paper.').waitFor();
  await saveHistory.click();
  await page.getByText('This citation is already in that list.').waitFor();
  await panel.getByLabel('New list name').fill('Accounting class');
  await panel.getByRole('button', { name: 'Create list' }).click();
  await panel.getByText('This list is empty.', { exact: false }).waitFor();
  await page.getByLabel('Title', { exact: true }).fill('Accounting basics');
  await page.getByRole('button', { name: 'Save to Accounting class' }).click();
  await page.getByText('Saved to Accounting class.').waitFor();

  await page.reload();
  await panel.locator('summary').click();
  const list = panel.getByRole('list', { name: 'Saved citations' });
  await panel.getByLabel('Citation list', { exact: true }).selectOption({ label: 'History — Final paper' });
  assert.match(await list.innerText(), /How cities grow/);
  assert.doesNotMatch(await list.innerText(), /Accounting basics/);
  await panel.getByLabel('Citation list', { exact: true }).selectOption({ label: 'Accounting class' });
  assert.match(await list.innerText(), /Accounting basics/);
  assert.doesNotMatch(await list.innerText(), /How cities grow/);

  await panel.getByRole('button', { name: 'Rename this list' }).click();
  await panel.getByLabel('Rename list').fill('ACC 211 — Assignments');
  await panel.getByRole('button', { name: 'Save name' }).click();
  await panel.getByText('List renamed.').waitFor();
  assert.match(await list.innerText(), /Accounting basics/);
  await panel.getByRole('button', { name: 'Remove citation' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove citation' }).click();
  await panel.getByText('This list is empty.', { exact: false }).waitFor();
  await panel.getByLabel('Citation list', { exact: true }).selectOption({ label: 'History — Final paper' });
  await list.getByText('How cities grow', { exact: true }).waitFor();
});

test('an assignment can save, edit, unlink, and reuse a research source without losing the citation', async () => {
  await page.goto(url + '#/planner/new');
  await page.getByLabel('Name', { exact: true }).fill('Research paper');
  await page.getByRole('button', { name: 'Save item' }).click();
  await page.getByRole('link', { name: 'Research paper', exact: true }).click();
  const assignmentUrl = page.url();
  const sources = page.getByTestId('assignment-research');
  await sources.getByText('No research sources linked yet.').waitFor();
  await sources.getByRole('link', { name: 'Add research source' }).click();
  const listPanel = page.getByTestId('citation-lists');
  await listPanel.locator('summary').click();
  await listPanel.getByLabel('New list name').fill('Sources for my paper');
  await listPanel.getByRole('button', { name: 'Create list' }).click();
  await listPanel.getByText('List created.').waitFor();

  assert.equal(await page.getByLabel('Assignment', { exact: true }).locator('option:checked').textContent(), 'Research paper');
  const link = page.getByLabel('Page URL', { exact: true });
  await page.getByLabel('Title', { exact: true }).fill('How cities change');
  await page.getByLabel('Website name', { exact: true }).fill('Example Research');
  await page.getByLabel('What claim does this source support?').fill('Zoning policies can affect housing supply.');
  await link.fill('https://research.example.edu/article?access_token=private');
  await page.getByRole('button', { name: 'Generate citation' }).click();
  const save = page.getByRole('button', { name: 'Save and link to assignment' });
  assert.ok(await save.isDisabled(), 'A token-bearing link must not be saved');
  await link.fill('https://research.example.edu/article?id=22');
  assert.ok(await save.isEnabled());
  await listPanel.getByText('This list is empty.', { exact: false }).waitFor();
  await save.click();
  await page.getByText('Saved to Sources for my paper and linked to Research paper.').waitFor();

  await page.getByRole('link', { name: 'Back to assignment' }).click();
  assert.equal(page.url(), assignmentUrl);
  await page.reload();
  await sources.getByText('Supports: Zoning policies can affect housing supply.').waitFor();
  assert.equal(await sources.getByRole('link', { name: 'Open source' }).getAttribute('href'), 'https://research.example.edu/article?id=22');
  await sources.getByText('In Sources for my paper', { exact: false }).waitFor();
  await sources.getByRole('button', { name: 'Edit evidence note' }).click();
  await sources.getByRole('textbox', { name: 'What claim does this source support?' }).fill('Unsaved change');
  await sources.getByRole('button', { name: 'Cancel' }).click();
  await sources.getByText('Supports: Zoning policies can affect housing supply.').waitFor();
  await sources.getByRole('button', { name: 'Edit evidence note' }).click();
  await sources.getByRole('textbox', { name: 'What claim does this source support?' }).fill('Page 22 compares zoning and housing supply.');
  await sources.getByRole('button', { name: 'Save evidence note' }).click();
  await sources.getByText('Evidence note saved.').waitFor();
  await page.reload();
  await sources.getByText('Supports: Page 22 compares zoning and housing supply.').waitFor();

  await page.goto(url + '#/planner');
  await page.getByRole('link', { name: 'Midterm exam', exact: true }).click();
  await sources.getByText('No research sources linked yet.').waitFor();
  await page.goto(assignmentUrl);
  const unlink = sources.getByRole('button', { name: 'Unlink from assignment' });
  const confirm = page.getByRole('dialog', { name: 'Unlink this research source?' });
  await unlink.click();
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await sources.getByText('Supports: Page 22 compares zoning and housing supply.').waitFor();
  await unlink.click();
  await confirm.getByRole('button', { name: 'Unlink source' }).click();
  await sources.getByText('No research sources linked yet.').waitFor();
  await page.reload();
  await sources.getByText('No research sources linked yet.').waitFor();

  await page.goto(url + '#/notes/citations');
  await listPanel.locator('summary').click();
  await listPanel.getByLabel('Citation list', { exact: true }).selectOption({ label: 'Sources for my paper' });
  const saved = listPanel.getByRole('list', { name: 'Saved citations' });
  await saved.getByText('How cities change', { exact: true }).waitFor();
  await saved.getByText('Supports: Page 22 compares zoning and housing supply.').waitFor();
  await saved.getByText('Not linked to an assignment', { exact: false }).waitFor();
  assert.equal(await saved.getByRole('link', { name: 'Open source' }).getAttribute('href'), 'https://research.example.edu/article?id=22');
  await saved.getByRole('button', { name: 'Link to assignment', exact: true }).click();
  const existing = saved.getByRole('button', { name: 'Link saved source' });
  assert.ok(await existing.isDisabled(), 'Requires explicit assignment selection');
  await saved.getByLabel('Assignment for this saved source').selectOption({ label: 'Midterm exam' });
  await existing.click();
  await listPanel.getByText('Source linked to Midterm exam.').waitFor();
  assert.equal(await saved.getByRole('listitem').count(), 1, 'Relinking does not clone the saved citation');
  await page.goto(url + '#/planner');
  await page.getByRole('link', { name: 'Midterm exam', exact: true }).click();
  await sources.getByText('Supports: Page 22 compares zoning and housing supply.').waitFor();
  assert.equal(await sources.getByRole('link', { name: 'Open source' }).getAttribute('href'), 'https://research.example.edu/article?id=22');
  await page.goto(assignmentUrl);
  await sources.getByText('No research sources linked yet.').waitFor();
});

test('rechecking directions previews changes and only adopts a clear date after form save', async () => {
  await page.goto(url + '#/planner/new');
  await page.getByLabel('Name', { exact: true }).fill('Assignment revision test');
  const due = page.getByLabel('Due date', { exact: true });
  const details = page.getByPlaceholder('Pages 40 to 52, odd problems only');
  const link = 'https://assignments.example.edu/update';
  const original = 'Write the opening paragraph.\nMy personal note stays.\nSource: ' + link;
  await due.fill('2028-11-15');
  await details.fill(original);
  await page.getByRole('button', { name: 'Save item' }).click();
  await page.getByRole('link', { name: 'Assignment revision test', exact:true }).click();
  const changes = page.getByTestId('assignment-source-review');
  let requests = 0;
  await page.route(link, route => {
    requests++;
    assert.equal(route.request().method(), 'GET');
    assert.equal(route.request().headers().cookie, undefined);
    return route.fulfill({body:'Title: Assignment revision test\nDue: November 17, 2028\nInstructions: Write the opening paragraph.\nAdd the new example.',
      contentType:'text/plain', headers:{'access-control-allow-origin':'*'}});
  });
  await changes.getByText('Check for changes to instructions', {exact:true}).click();
  assert.equal(requests, 0, 'Opening comparison makes no public request');
  const now = changes.getByRole('textbox', { name:'Updated assignment instructions' });
  await now.fill('Due: Friday\nInstructions: Read the example.');
  await changes.getByRole('button', {name:'Compare with my assignment'}).click();
  await changes.getByText(/No date suggested/).waitFor();
  assert.equal(await changes.getByRole('button', {name:'Use this date in the form'}).count(), 0);
  assert.equal(requests, 0, 'Private pasted directions are not fetched');
  await now.fill('');
  await changes.getByRole('button', {name:'Read saved public link'}).click();
  await changes.getByText(/Page text is ready/).waitFor();
  assert.equal(requests, 1);
  await changes.getByRole('button', {name:'Compare with my assignment'}).click();
  await changes.getByText('Add the new example.', {exact:true}).waitFor();
  await changes.getByText('My personal note stays.', {exact:true}).waitFor();
  await changes.getByText(/Date in the newer text: 2028-11-17/).waitFor();
  assert.equal(await details.inputValue(), original);
  assert.equal(await due.inputValue(), '2028-11-15');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await changes.getByRole('button', {name:'Use this date in the form'}).click();
  assert.equal(await due.inputValue(), '2028-11-17');
  assert.equal(await details.inputValue(), original);
  await page.getByRole('button', {name:'Save item',exact:true}).click();
  await page.getByRole('link', {name:'Assignment revision test',exact:true}).click();
  assert.equal(await due.inputValue(), '2028-11-17');
  assert.equal(await details.inputValue(), original);
});

test('public research metadata is an explicit read and fills only available empty fields', async () => {
  await page.goto(url + '#/notes/citations');
  await page.getByLabel('Source type').selectOption('web');
  await page.getByLabel('Title', { exact: true }).fill('Title I verified');
  const source = page.getByLabel('Page URL', { exact: true });
  let publicRequests = 0;
  let privateRequests = 0;
  const publicPage = 'https://research.example.edu/paper-27';
  await page.route(publicPage, (route) => {
    publicRequests += 1;
    return route.fulfill({
      status: 200, contentType: 'text/html',
      headers: { 'access-control-allow-origin': '*' },
      body: '<html><head><meta name="citation_title" content="Found title"><meta name="citation_author" content="Rivera, Maya"><meta name="citation_publication_date" content="2027-02-08"><meta property="og:site_name" content="Example Journal"><script>window.researchScriptRan=true</script></head><body>Full article not copied.</body></html>',
    });
  });
  await page.route('https://canvas.example.edu/**', (route) => {
    privateRequests += 1;
    return route.abort();
  });
  await source.fill(publicPage + '?irrelevant=1#heading');
  assert.equal(publicRequests, 0, 'Pasting a link does not fetch it');
  await page.getByRole('button', { name: 'Read public page' }).click();
  await page.getByText('Check the imported details', { exact: false }).waitFor();
  assert.equal(publicRequests, 1);
  assert.equal(await page.getByLabel('Title', { exact: true }).inputValue(), 'Title I verified');
  assert.equal(await page.getByLabel('Authors (if listed)').inputValue(), 'Rivera, Maya');
  assert.equal(await page.getByLabel('Publication date').inputValue(), '2027-02-08');
  assert.equal(await page.getByLabel('Website name').inputValue(), 'Example Journal');
  assert.equal(await page.evaluate(() => window.researchScriptRan), undefined);
  assert.equal(await page.getByRole('region', { name: 'Citation preview' }).count(), 0);
  await source.fill('https://canvas.example.edu/private');
  await page.getByRole('button', { name: 'Read public page' }).click();
  await page.getByText('For school portals or private documents', { exact: false }).waitFor();
  assert.equal(privateRequests, 0);
  await page.unroute(publicPage);
  await page.unroute('https://canvas.example.edu/**');
});

test('a saved syllabus PDF can suggest a hidden Zoom link without adding it to any meeting', async () => {
  await page.goto(url + '#/courses');
  await page.getByRole('link', { name: /History workshop/ }).first().click();
  const id = page.url().split('/').at(-1);
  await page.goto(url + '#/planner?course=' + id + '&syllabus=1');
  const panel = page.getByTestId('syllabus-import');
  const stream = 'BT /F1 12 Tf 30 150 Td (Online classroom) Tj ET';
  const data = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 220 180] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> /Annots [6 0 R] >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Annot /Subtype /Link /Rect [30 145 130 165] /A << /S /URI /URI (https://school.zoom.us/j/1122334455) >> >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = data.map((object, i) => {const offset=pdf.length; pdf += `${i+1} 0 obj\n${object}\nendobj\n`; return offset;});
  const xref = pdf.length;
  pdf += 'xref\n0 7\n0000000000 65535 f \n' + offsets.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')
    + `trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  await panel.getByLabel('Syllabus file').setInputFiles({name:'online-class.pdf', mimeType:'application/pdf', buffer:Buffer.from(pdf)});
  await panel.getByText('Review online meeting links found in the syllabus').click();
  const found = panel.getByLabel('Links found in the syllabus');
  await found.selectOption('https://school.zoom.us/j/1122334455');
  assert.equal(await panel.getByLabel('Online meeting link', {exact:true}).inputValue(), 'https://school.zoom.us/j/1122334455');
  assert.equal(await panel.getByRole('button', {name:'Save meeting link'}).isDisabled(), true, 'no meetings were chosen');
});

test('syllabus contact parsing never pairs unrelated or conflicting emails', async () => {
  const { suggestSyllabusContacts } = await import('../src/data/syllabusContacts.ts');
  const { cleanCourseContacts, contactEmailLinks } = await import('../src/data/courseContactRules.ts');
  const result = suggestSyllabusContacts([
    'Instructor: Dr. Avery Chen, PhD',
    'Office Hours: Mondays 2–3 PM',
    'Office Location: Science 103',
    'Email: achen+class@example.com',
    'Teaching Assistant: Jordan Reyes <jordan@example.com>',
    'Technical Support: help@example.com',
    'Email: service@example.com',
    'Professor: Riley Jones',
    'Professor Email: first@example.com',
    'Email: second@example.com',
    'Teacher: Cameron Park',
    'Contact the library at info@example.com for textbook support.',
  ].join('\n'));
  const withoutEvidence = result.contacts.map(({ evidence, ...item }) => item);
  assert.deepEqual(withoutEvidence, [
    { role: 'Instructor', name: 'Dr. Avery Chen', email: 'achen+class@example.com', officeHours: 'Mondays 2–3 PM', location: 'Science 103' },
    { role: 'Teaching assistant', name: 'Jordan Reyes', email: 'jordan@example.com' },
    { role: 'Instructor', name: 'Riley Jones', email: '' },
    { role: 'Instructor', name: 'Cameron Park', email: '' },
  ]);
  assert.equal(result.ambiguous, true);
  assert.deepEqual(suggestSyllabusContacts('Professor:\nDr. Avery Chen\n\nEmail: achen@example.com').contacts.map(item => item.email), ['achen@example.com']);
  assert.deepEqual(suggestSyllabusContacts('Report absences to help@example.com.').contacts, []);
  assert.equal(contactEmailLinks('https://example.com'), null);
  assert.equal(contactEmailLinks('one@example.com,bcc@example.com'), null);
  const address = 'someone+class@example.com';
  const links = contactEmailLinks(address);
  assert.equal(links.mail, 'mailto:someone%2Bclass@example.com');
  assert.equal(new URL(links.gmail).searchParams.get('to'), address);
  const contact = { id: 'test-1', ...withoutEvidence[0] };
  assert.deepEqual(cleanCourseContacts([contact, { ...contact, id: 'other', email: 'bad\n@address.com' }]), [contact]);
});

function makeContactPdf(lines) {
  const escape = s => s.replace(/[\\()]/g, '\\$&');
  const stream = 'BT /F 10 Tf 55 750 Td 18 TL\n' + lines.map(line => '(' + escape(line) + ') Tj T*').join('\n') + '\nET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F 5 0 R >> >> >>',
    '<< /Length ' + Buffer.byteLength(stream) + ' >>\nstream\n' + stream + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
    return offset;
  });
  const xref = pdf.length;
  pdf += 'xref\n0 6\n0000000000 65535 f \n' + offsets.map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('') +
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(pdf);
}

test('mobile syllabus contact review saves only confirmed fields and leaves deadlines alone', async () => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(url + '#/courses');
  await revealCourseForm(page);
  await page.getByLabel('Course name').fill('Synthetic Design Studio');
  await page.getByRole('button', { name: 'Create course' }).click();
  await page.getByRole('heading', { name: 'Synthetic Design Studio', exact: true }).waitFor();
  const courseUrl = page.url();
  const emptyContact = page.getByTestId('course-contacts');
  for (const label of ['Name', 'Email address', 'Office hours (optional)']) {
    assert.equal(await emptyContact.getByLabel(label, { exact: true }).inputValue(), '');
  }
  assert.equal(await emptyContact.getByRole('button', { name: 'Save contact' }).isDisabled(), true);
  await page.getByRole('link', { name: 'Upload Syllabus', exact: true }).click();
  const panel = page.getByTestId('syllabus-import');
  const contacts = panel.getByTestId('syllabus-contact-review');
  await panel.getByLabel('Syllabus file').setInputFiles({
    name: 'studio-syllabus.pdf', mimeType: 'application/pdf', buffer: makeContactPdf([
      'Instructor: Dr. Avery Chen', 'Office Hours: Tuesdays 2 to 3 PM', 'Office: Arts Building 220',
      'Email: achen@example.com', 'Teaching Assistant: Robin Cruz - robin@example.com',
      'IT help: help@example.com', 'Term paper - 2028-03-03',
    ]),
  });
  await panel.getByRole('link', { name: 'studio-syllabus.pdf', exact: true }).waitFor();
  const teacher = contacts.getByRole('group', { name: 'Instructor suggested from the syllabus' });
  const assistant = contacts.getByRole('group', { name: 'Teaching assistant suggested from the syllabus' });
  assert.equal(await teacher.getByLabel('Name').inputValue(), 'Dr. Avery Chen');
  assert.equal(await teacher.getByLabel('Email address').inputValue(), 'achen@example.com');
  assert.equal(await teacher.getByLabel('Office hours (optional)').inputValue(), 'Tuesdays 2 to 3 PM');
  assert.equal(await teacher.getByLabel('Office or meeting location (optional)').inputValue(), 'Arts Building 220');
  assert.equal(await assistant.getByLabel('Email address').inputValue(), 'robin@example.com');
  assert.equal(await contacts.getByRole('button', { name: 'Save to course contacts' }).count(), 2);
  const count = () => page.evaluate(async name => {
    const request = indexedDB.open('study-forge');
    const db = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const read = db.transaction('courses', 'readonly').objectStore('courses').getAll();
    return await new Promise((resolve, reject) => {
      read.onsuccess = () => { resolve(read.result.find(item => item.name === name).contacts?.length ?? 0); db.close(); };
      read.onerror = () => reject(read.error);
    });
  }, 'Synthetic Design Studio');
  assert.equal(await count(), 0);
  await teacher.getByRole('button', { name: 'Save to course contacts' }).click();
  await contacts.getByText(/Dr. Avery Chen is saved/).waitFor();
  assert.equal(await count(), 1);
  await panel.getByText('Term paper · 2028-03-03 · Assignment').waitFor();
  await panel.getByRole('button', { name: 'Add this deadline' }).click();
  await panel.getByText('Added 1 deadline.').waitFor();
  await assistant.getByLabel('Email address').fill('robin+studio@example.com');
  await assistant.getByRole('button', { name: 'Save to course contacts' }).click();
  await contacts.getByText(/Robin Cruz is saved/).waitFor();

  await page.goto(courseUrl);
  const saved = page.getByTestId('course-contacts');
  await saved.getByText('robin+studio@example.com', { exact: true }).waitFor();
  assert.equal(await count(), 2);
  const gmail = await saved.getByRole('link', { name: 'Open Gmail draft for Robin Cruz' }).getAttribute('href');
  assert.equal(new URL(gmail).searchParams.get('to'), 'robin+studio@example.com');
  assert.equal(await saved.getByRole('link', { name: 'Open email app for Robin Cruz' }).getAttribute('href'), 'mailto:robin%2Bstudio@example.com');
  await saved.getByRole('button', { name: 'Copy email for Dr. Avery Chen' }).click();
  await saved.getByText('Email address copied.').waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'achen@example.com');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), true);

  await page.getByRole('link', { name: 'Upload Syllabus', exact: true }).click();
  await panel.getByLabel('Syllabus file').setInputFiles({
    name: 'updated-contact.txt', mimeType: 'text/plain',
    buffer: Buffer.from('Instructor: Dr. Avery Chen\nEmail: changed@example.com'),
  });
  await contacts.getByText(/A matching contact is already saved/).waitFor();
  assert.equal(await contacts.getByRole('button', { name: 'Save to course contacts' }).isDisabled(), true);
  await page.goto(courseUrl);
  await saved.getByText('achen@example.com', { exact: true }).waitFor();
  assert.equal(await saved.getByText('changed@example.com', { exact: true }).count(), 0);
  await saved.getByRole('button', { name: 'Edit contact for Dr. Avery Chen' }).click();
  await saved.getByLabel('Email address').fill('confirmed@example.com');
  await saved.getByRole('button', { name: 'Save contact' }).click();
  await saved.getByText('confirmed@example.com', { exact: true }).waitFor();
  await page.reload();
  await saved.getByText('confirmed@example.com', { exact: true }).waitFor();
});

test('K–12 course contacts show blank editable fields and save with no syllabus', async () => {
  await page.goto(url + '#/courses');
  await revealCourseForm(page);
  await page.getByLabel('Course name').fill('Synthetic Teacher Contact Class');
  await page.getByRole('button', {name:'Create course'}).click();
  await page.getByRole('heading', {name:'Synthetic Teacher Contact Class',exact:true}).waitFor();
  const courseUrl=page.url();
  for (const level of ['elementary','middle','high']) {
    await page.goto(url + '#/settings/school');
    await page.getByTestId('school-level').selectOption(level);
    await page.goto(courseUrl);
    const contacts = page.getByTestId('course-contacts');
    for (const label of ['Name','Email address','Office hours (optional)']) {
      const field = contacts.getByLabel(label,{exact:true});
      await field.waitFor();
      assert.equal(await field.inputValue(),'');
    }
    await contacts.getByText(/No syllabus is required/).waitFor();
  }
  const contacts = page.getByTestId('course-contacts');
  await contacts.getByLabel('Name',{exact:true}).fill('Morgan Example');
  await contacts.getByLabel('Email address',{exact:true}).fill('morgan@example.com');
  await contacts.getByLabel('Office hours (optional)',{exact:true}).fill('After school on Wednesdays');
  await contacts.getByRole('button',{name:'Save contact',exact:true}).click();
  await contacts.getByText('Contact saved.',{exact:true}).waitFor();
  await page.reload();
  await contacts.getByText('morgan@example.com',{exact:true}).waitFor();
  await contacts.getByText('Office hours: After school on Wednesdays',{exact:true}).waitFor();
});
