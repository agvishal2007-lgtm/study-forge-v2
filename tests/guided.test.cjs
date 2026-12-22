const { mainTab, tools, openTool } = require('./workspace-navigation.cjs');
// Guided Study acceptance tests, in a real browser, following the spec's rules.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const URL_BASE = 'http://localhost:4178/';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-guided-'));
const shots = path.join(__dirname, '..', 'test-output');
fs.mkdirSync(shots, { recursive: true });
const NO_PICKER = 'delete window.showSaveFilePicker;';
let server;
let context;
let page;
const pageErrors = [];
let backupFile;

async function open(profile = 'main') {
  await context?.close().catch(() => undefined);
  context = await chromium.launchPersistentContext(path.join(work, profile), { acceptDownloads: true, viewport: { width: 1280, height: 800 } });
  await returningStudent(context);
  await context.addInitScript(NO_PICKER);
  page = context.pages()[0] ?? (await context.newPage());
  page.on('pageerror', (error) => pageErrors.push(`${error.message}${error.stack ? `\n${error.stack}` : ''}`));
  await page.goto(URL_BASE);
}
// On a phone, sections that aren't on the bottom bar are under More.
const nav = (name) => openTool(page, name);
const submit = () => page.getByRole('button', { name: 'Submit answer' });
const proceed = (name = 'Continue') => page.getByRole('button', { name, exact: true }).click();
const question = () => page.getByTestId('question');
const attempt = () => question().getAttribute('data-attempt');
const choose = (text) => page.getByRole('radio', { name: text, exact: true }).check();
const lessonProgress = () => page.getByTestId('lesson-progress').textContent();
const courseProgress = () => page.getByTestId('course-progress').textContent();
const statusText = () => page.getByTestId('status').textContent();

/** Moves one teaching step forward and waits for it to appear. Returns false on the last step. */
async function nextStep() {
  const text = await page.locator('.step-count').textContent();
  const [, current, total] = text.match(/step (\d+) of (\d+)/);
  if (current === total) return false;
  await proceed();
  await page.locator('.step-count', { hasText: `step ${Number(current) + 1} of ${total}` }).waitFor();
  return true;
}
async function throughTeaching() {
  await page.getByTestId('teaching').waitFor();
  while (await nextStep());
  await proceed('Start practice');
}
async function answerChoice(text) {
  await question().waitFor();
  await choose(text);
  await submit().click();
  await page.getByTestId('feedback').waitFor();
}
async function explain(ratings) {
  await page.getByLabel('Your explanation').fill('In my own words with imperfect grammer');
  await page.getByRole('button', { name: 'Check my explanation' }).click();
  const points = page.locator('.key-point');
  await points.first().waitFor();
  const count = await points.count();
  for (let i = 0; i < count; i++) await points.nth(i).getByRole('radio', { name: ratings[i] ?? ratings[0] }).check();
  await proceed('Finish check');
}

before(async () => {
  server = spawn('npx', ['vite', 'preview', '--port', '4178', '--strictPort'], { cwd: path.join(__dirname, '..'), stdio: 'ignore', detached: true });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(URL_BASE)).ok) break; } catch { /* still starting */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  await open();
});

after(async () => {
  await context?.close().catch(() => undefined);
  if (server) process.kill(-server.pid);
  fs.rmSync(work, { recursive: true, force: true });
});

test('a new topic teaches first, in simple steps, and shows no question', async () => {
  await nav('Study');
  await page.goto(new URL('#/study?examples=1', page.url()).href);
  await page.getByRole('button', { name: 'Add example lesson' }).click();
  await page.getByRole('link', { name: 'The accounting equation', exact: true }).click();
  await page.getByTestId('teaching').waitFor();
  assert.equal(await question().count(), 0);
  assert.equal(await page.getByRole('radio').count(), 0);
  assert.match(await statusText(), /Not started/);
  await page.screenshot({ path: path.join(shots, 'guided-teach.png') });
  await proceed();
  await page.getByRole('heading', { name: 'What it means' }).waitFor();
  assert.match(await statusText(), /Learning/);
  await proceed('Back');
  await page.getByRole('heading', { name: 'The accounting equation' }).waitFor();
  const steps = [];
  do steps.push(await page.locator('.session-card h2').textContent()); while (await nextStep());
  assert.deepEqual(steps, ['The accounting equation', 'What it means', 'Why it matters', 'The parts', 'A realistic example', 'Walk through it', 'The most important idea']);
});

test('clicking through teaching earns nothing', async () => {
  assert.match(await lessonProgress(), /0\/2 checkpoints mastered/);
  assert.match(await courseProgress(), /0\/1 lesson completed/);
  await proceed('Start practice');
  await question().waitFor();
  assert.match(await lessonProgress(), /0\/2 checkpoints mastered/);
});

test('one question at a time, nothing preselected, nothing revealed, no auto-submit', async () => {
  assert.equal(await question().count(), 1);
  assert.equal(await page.getByRole('radio').count(), 4);
  assert.equal(await page.getByRole('radio', { checked: true }).count(), 0);
  assert.equal(await submit().isDisabled(), true);
  const html = await page.content();
  assert.ok(!html.includes('A liability is something the business owes'), 'the explanation must not be in the page yet');
  assert.ok(!/data-correct/.test(html), 'nothing marks the right answer');
  await page.screenshot({ path: path.join(shots, 'guided-question.png') });
  await choose('A loan the business must repay');
  await page.waitForTimeout(300);
  await question().waitFor();
  assert.equal(await page.getByTestId('feedback').count(), 0, 'choosing alone must not submit');
  assert.equal(await submit().isDisabled(), false);
});

test('submitting shows feedback, and the next question starts with nothing selected', async () => {
  await submit().click();
  await page.getByTestId('feedback').waitFor();
  await page.getByText("That's right.").waitFor();
  await page.getByText('A liability is something the business owes').waitFor();
  assert.match(await page.getByTestId('answer-counts').textContent(), /1 answered: 1 right, 0 wrong/);
  await proceed();
  await question().waitFor();
  assert.equal(await page.getByRole('radio', { checked: true }).count(), 0);
  assert.equal(await submit().isDisabled(), true);
  await page.getByText('What is equity?').waitFor();
});

test('reloading mid-question keeps the same question and counts nothing twice', async () => {
  const before = await attempt();
  await page.reload();
  await question().waitFor();
  assert.equal(await attempt(), before);
  assert.equal(await page.getByRole('radio', { checked: true }).count(), 0);
  assert.match(await page.getByTestId('answer-counts').textContent(), /1 answered/);
  await page.getByRole('radio', { name: '$6,000', exact: true }).check();
  await submit().dblclick();
  await page.getByTestId('feedback').waitFor();
  await page.waitForTimeout(200);
  assert.match(await page.getByTestId('answer-counts').textContent(), /2 answered: 2 right/);
  await page.reload();
  await page.getByTestId('feedback').waitFor();
  assert.match(await page.getByTestId('answer-counts').textContent(), /2 answered: 2 right/);
  await proceed();
});

test('a typed answer keeps its draft through a reload, and an exact match grades itself', async () => {
  await page.getByLabel('Your answer').waitFor();
  assert.equal(await submit().isDisabled(), true);
  await page.getByLabel('Your answer').fill('$12,0');
  await page.waitForTimeout(600);
  await page.reload();
  await page.getByLabel('Your answer').waitFor();
  assert.equal(await page.getByLabel('Your answer').inputValue(), '$12,0');
  assert.match(await page.getByTestId('answer-counts').textContent(), /2 answered/, 'a draft is not an answer');
  await page.getByLabel('Your answer').fill('$12,000');
  await submit().click();
  await page.getByText("That's right.").waitFor();
  assert.match(await page.getByTestId('answer-counts').textContent(), /3 answered: 3 right/);
  await proceed();
});

test('a miss reteaches with a different example, then gives a new question', async () => {
  const missed = await attempt();
  await answerChoice('Assets go up by $500');
  await page.getByText('Not quite.').waitFor();
  await page.getByText('Cash goes down by $500').waitFor();
  await proceed();
  await page.getByTestId('reteach').waitFor();
  await page.getByText('A different example:').waitFor();
  await page.getByText('Using $50 of cash to buy textbooks').waitFor();
  await page.screenshot({ path: path.join(shots, 'guided-reteach.png') });
  await proceed('Try another question');
  await question().waitFor();
  assert.notEqual(await attempt(), missed);
  await page.getByText('buys a $1,000 mixer on credit').waitFor();
  assert.equal(await page.getByText('buys a $500 oven').count(), 0, 'not the question just missed');
});

test('missing the same idea twice is Needs Review, with choices and no dead end', async () => {
  await answerChoice('Nothing changes until she pays');
  await proceed();
  await page.getByTestId('stuck').waitFor();
  await page.screenshot({ path: path.join(shots, 'guided-stuck.png') });
  assert.match(await statusText(), /Needs review/);
  assert.match(await lessonProgress(), /0\/2 checkpoints mastered/);
  await page.getByRole('link', { name: 'Move on and return later' }).waitFor();
  await nav('Study');
  await page.getByRole('heading', { name: 'Needs review' }).waitFor();
  await page.getByRole('link', { name: 'The accounting equation', exact: true }).first().click();
  await page.getByTestId('stuck').waitFor();
  await proceed('Try another example');
  await page.getByTestId('reteach').waitFor();
  await proceed('Try another question');
  await question().waitFor();
});

test('recovering works, and right answers alone do not produce mastery', async () => {
  // Earlier right answers were kept: only the missed questions come back.
  await page.getByText('buys a $').waitFor();
  const text = await question().textContent();
  await answerChoice(text.includes('oven') ? 'One asset goes down and another goes up, so total assets stay the same' : 'Assets and liabilities both go up by $1,000');
  await proceed();
  await page.waitForTimeout(100);
  if (await question().count()) {
    const second = await question().textContent();
    await answerChoice(second.includes('oven') ? 'One asset goes down and another goes up, so total assets stay the same' : 'Assets and liabilities both go up by $1,000');
    await proceed();
  }
  await page.getByLabel('Your explanation').waitFor();
  assert.notEqual(await page.getByTestId('mastered').count(), 1);
  assert.doesNotMatch(await statusText(), /Mastered/);
  assert.match(await lessonProgress(), /0\/2 checkpoints mastered/);
});

test('a weak explanation shows what is missing and allows another try', async () => {
  assert.equal(await page.getByRole('button', { name: 'Check my explanation' }).isDisabled(), true);
  await explain(['I included this', 'Partly', 'I missed this']);
  await page.getByTestId('explain-result').waitFor();
  await page.getByRole('heading', { name: 'Almost there' }).waitFor();
  await page.getByText('Assets always equal liabilities plus equity').waitFor();
  await page.screenshot({ path: path.join(shots, 'guided-explain.png') });
  assert.match(await lessonProgress(), /0\/2 checkpoints mastered/);
  await proceed('Try explaining again');
});

test('full evidence earns mastery, counts rise, and the next checkpoint teaches first', async () => {
  await explain(['I included this']);
  await page.getByTestId('mastered').waitFor();
  await page.screenshot({ path: path.join(shots, 'guided-mastered.png') });
  await page.getByText('You checked your explanation yourself').waitFor();
  assert.match(await lessonProgress(), /1\/2 checkpoints mastered/);
  assert.match(await courseProgress(), /0\/1 lesson completed/, 'a partly finished lesson does not count');
  await proceed('Next checkpoint');
  await page.getByTestId('teaching').waitFor();
  await page.getByRole('heading', { name: 'Cash basis and accrual basis' }).waitFor();
  assert.equal(await question().count(), 0);
});

test('"I already know this" is shorter but still requires evidence', async () => {
  await proceed('I already know this');
  await question().waitFor();
  assert.match(await lessonProgress(), /1\/2 checkpoints mastered/);
  await context.setOffline(true); // The rest of this session runs with no internet.
  await answerChoice('When the customer pays');
  await proceed();
  await answerChoice("When it's incurred, even if it isn't paid yet");
  await proceed();
  await answerChoice('May');
  await proceed();
  await answerChoice('January');
  await proceed();
  await explain(['I included this']);
  await page.getByTestId('mastered').waitFor();
  await context.setOffline(false);
  assert.match(await lessonProgress(), /2\/2 checkpoints mastered/);
  assert.match(await courseProgress(), /1\/1 lesson completed/);
});

test('progress survives closing the browser', async () => {
  await open();
  await nav('Study');
  await page.getByText('1 of 1 lesson completed').waitFor();
  await page.getByText('2 of 2 checkpoints mastered').waitFor();
  await page.screenshot({ path: path.join(shots, 'guided-study.png'), fullPage: true });
});

test('students can write a lesson using chapters, with clear checks before saving', async () => {
  await page.getByText('Write a lesson manually', { exact: true }).click();
  await page.getByLabel('Lesson title').fill('Chapter 3: Depreciation');
  await page.getByLabel('Called a').selectOption('Chapter');
  await page.getByRole('button', { name: 'Create lesson' }).click();
  await page.getByRole('heading', { name: 'Chapter 3: Depreciation' }).waitFor();
  await page.getByRole('button', { name: 'Add checkpoint' }).click();
  await page.getByRole('heading', { name: 'New checkpoint' }).waitFor();
  await page.getByRole('button', { name: 'Save checkpoint' }).click();
  await page.getByTestId('editor-problems').getByText('Enter a checkpoint title').waitFor();
  await page.getByTestId('editor-problems').getByText('Question 1 needs a question').waitFor();
  await page.getByLabel('Checkpoint title').fill('Unfinished idea');
  await page.getByRole('button', { name: 'Remove question 1' }).click();
  await page.getByRole('button', { name: 'Save checkpoint' }).click();
  await page.getByRole('link', { name: 'Unfinished idea', exact: true }).click();
  await page.getByTestId('not-ready').waitFor();
  assert.equal(await question().count(), 0, 'never quiz on something untaught');
  await page.getByRole('link', { name: "Add what's missing" }).click();

  await page.getByLabel('The most important idea').fill('Depreciation spreads a cost over time.');
  await page.getByLabel('What it means, in simple words').fill('Depreciation spreads the cost of equipment across its useful life.');
  await page.getByRole('button', { name: 'Add question' }).click();
  await page.locator('.editor-question select').first().selectOption('short');
  await page.getByLabel('Question', { exact: true }).fill('Why spread the cost?');
  await page.getByLabel('Why this is the answer').fill('It matches the cost to the years it helps.');
  await page.getByRole('button', { name: 'Save checkpoint' }).click();
  await page.getByTestId('editor-problems').getByText('Question 1 needs a model answer').waitFor();
  await page.getByLabel(/Model answer/).fill('To match the cost to the years it is used.');
  await page.getByLabel(/Key points a good explanation/).fill('It spreads a cost over time.');
  await page.getByRole('button', { name: 'Add question' }).click();
  const second = page.locator('.editor-question').nth(1);
  await second.getByLabel('Question', { exact: true }).fill('A $10,000 van lasts 5 years. How much per year?');
  await second.getByLabel(/Answer choices/).fill('$2,000\n$5,000');
  await page.getByRole('button', { name: 'Save checkpoint' }).click();
  await page.getByTestId('editor-problems').getByText('Question 2 needs the number of its correct choice').waitFor();
  await second.getByLabel(/Which choice is correct/).fill('1');
  await page.getByRole('button', { name: 'Save checkpoint' }).click();
  await page.getByRole('heading', { name: 'Chapter 3: Depreciation' }).waitFor();
});

test('a student-written typed answer is self-checked and labeled that way', async () => {
  await page.getByRole('link', { name: 'Unfinished idea', exact: true }).click();
  await throughTeaching();
  await page.getByLabel('Your answer').fill('so the cost lines up with when its used');
  await submit().click();
  await page.getByTestId('self-check').waitFor();
  await page.getByText('To match the cost to the years it is used.').waitFor();
  assert.equal(await page.getByTestId('answer-counts').count(), 0, 'nothing is counted before the student marks it');
  await proceed('Yes, I got it');
  await page.getByTestId('feedback').getByText('which you checked yourself').waitFor();
  await page.reload();
  await page.getByTestId('feedback').waitFor();
  await proceed();
  await answerChoice('$2,000');
  await proceed();
  await explain(['I included this']);
  await page.getByTestId('mastered').waitFor();
  await page.getByRole('link', { name: 'Back to lesson' }).click();
  assert.match(await page.getByTestId('lesson-count').textContent(), /1 of 1 checkpoint mastered\. Lesson completed/);
});

test('a mastered checkpoint can be practised again without giving up the mastery', async () => {
  /*
   * The difference the owner's study system draws between reviewing and restarting. Before this the
   * only button on a mastered checkpoint was Start over, so a student wanting a refresher before an
   * exam had to give up the record of having mastered it to get one. This runs while the checkpoint
   * is still mastered, which is why it sits before the test that starts it over.
   */
  await page.getByRole('link', { name: 'Review Unfinished idea' }).click();
  await page.getByTestId('review-lead').getByText('Nothing here changes what you mastered').waitFor();

  for (let asked = 0; asked < 10; asked += 1) {
    const question = page.getByTestId('question');
    if (await question.count() === 0) break;
    const choice = question.getByRole('radio').first();
    if (await choice.count()) await choice.check();
    else await question.getByRole('textbox').fill('something');
    await question.getByRole('button', { name: 'Submit answer' }).click();
    await page.getByTestId('review-feedback').waitFor();
    await page.getByTestId('review-feedback').getByRole('button').click();
  }

  await page.getByTestId('review-score').waitFor();
  await page.getByText('is unchanged — reviewing never takes that away').waitFor();
  await page.getByRole('link', { name: 'Back to lesson' }).click();
  // Still mastered, still counted, and now noted as reviewed.
  assert.match(await page.getByTestId('lesson-count').textContent(), /1 of 1/);
  await page.locator('[data-testid^=earlier-]', { hasText: 'Reviewed' }).waitFor();
});

test('starting over gives a fresh attempt and keeps what the last one showed', async () => {
  await page.getByRole('button', { name: 'Start Unfinished idea over' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  assert.match(await page.getByTestId('lesson-count').textContent(), /1 of 1/);
  await page.getByRole('button', { name: 'Start Unfinished idea over' }).click();
  // The dialog promises the history is kept, so the test holds it to that promise.
  await page.getByRole('dialog').getByText('If you mastered this already, it still says so').waitFor();
  await page.getByRole('dialog').getByRole('button', { name: 'Start it over' }).click();
  await page.locator('[data-testid=lesson-count]', { hasText: '0 of 1' }).waitFor();
  await page.getByRole('link', { name: 'Unfinished idea', exact: true }).waitFor();
  await page.getByText('2 practice questions').waitFor();
  /*
   * The point of the change: the work starts again, and what the student really did is still on the
   * screen with its date. Before this, starting over deleted the record, so a checkpoint mastered
   * in September and refreshed in November had never been mastered at all.
   */
  const earlier = page.locator('[data-testid^=earlier-]').first();
  await earlier.waitFor();
  assert.match(await earlier.textContent(), /Started over once · mastered/);
  await page.getByRole('button', { name: 'Delete Unfinished idea' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('link', { name: 'Unfinished idea', exact: true }).waitFor();
});

test('Today recommends what to study next, with the reason', async () => {
  await nav('Today');
  await page.getByTestId('next-up').getByRole('link', { name: 'Unfinished idea', exact: true }).waitFor();
  await page.getByTestId('next-up').getByText('This is next in order').waitFor();
  await page.screenshot({ path: path.join(shots, 'today-next.png') });
});

test('a failed save says so and loses nothing', async () => {
  await page.getByTestId('next-up').getByRole('link', { name: 'Unfinished idea', exact: true }).click();
  await page.getByTestId('teaching').waitFor();
  await page.evaluate(() => {
    window.__put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = () => { throw new DOMException('disk trouble', 'UnknownError'); };
  });
  await page.getByRole('button', { name: /Start practice|Continue/ }).first().click();
  await page.getByRole('alert').getByText("That wasn't saved").waitFor();
  await page.getByTestId('teaching').waitFor();
  await page.evaluate(() => { IDBObjectStore.prototype.put = window.__put; });
  await page.getByRole('button', { name: /Start practice|Continue/ }).first().click();
  await page.getByRole('alert').waitFor({ state: 'detached' });
});

test('backup restores lessons and progress into a fresh browser', async () => {
  await nav('Settings');
  await page.getByTestId('backup-summary').getByText('2 lessons').waitFor();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Create backup' }).click()]);
  await page.getByTestId('backup-result').waitFor();
  backupFile = path.join(work, 'backup.zip');
  await file.saveAs(backupFile);
  await open('fresh');
  await nav('Settings');
  await page.getByTestId('restore-input').setInputFiles(backupFile);
  await page.getByRole('dialog').getByRole('button', { name: 'Restore' }).click();
  await page.getByTestId('restore-report').getByText('2 lessons').waitFor();
  await nav('Study');
  await page.getByText('2 of 2 checkpoints mastered').waitFor();
  await page.getByRole('link', { name: 'Lesson 1: How accounting keeps score' }).click();
  await page.locator('[data-testid=lesson-count]', { hasText: 'Lesson completed' }).waitFor();
  await page.getByRole('link', { name: 'Cash basis and accrual basis', exact: true }).click();
  await page.getByTestId('mastered').waitFor();
  await nav('Settings');
  await page.getByTestId('restore-input').setInputFiles(backupFile);
  await page.getByRole('dialog').getByRole('button', { name: 'Restore' }).click();
  await page.getByTestId('restore-report').getByText('0 lessons').waitFor();
});

test('deleting a lesson asks first, and deleting a course keeps its lessons', async () => {
  await nav('Courses');
  await page.getByRole('link', { name: /Sample: Accounting Basics/ }).click();
  await page.getByRole('button', { name: 'Move to Trash' }).click();
  await page.getByRole('heading', { name: 'Courses', exact: true }).waitFor();
  await page.goto(`${URL_BASE}#/trash`);
  await page.getByTestId('trash-list').waitFor();
  await page.getByRole('button', { name: /^Permanently delete / }).first().click();
  await page.getByRole('dialog').getByText('notes and other work stay').waitFor();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete course, keep the work' }).click();
  await page.getByTestId('trash-message').filter({ hasText: 'Permanently deleted' }).waitFor();
  await nav('Study');
  await page.getByRole('heading', { name: 'No course' }).waitFor();
  await page.getByRole('link', { name: 'Lesson 1: How accounting keeps score' }).click();
  await page.getByRole('button', { name: 'Delete lesson' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete lesson' }).click();
  await page.getByRole('heading', { name: 'Study', exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Lesson 1: How accounting keeps score' }).count(), 0);
});

test('phone layout works with all seven destinations, including during study', async () => {
  await page.setViewportSize({ width: 360, height: 700 });
  const overflow = () => page.evaluate(() => {
    const main = document.querySelector('main');
    const nav = document.querySelector('nav');
    return Math.max(document.documentElement.scrollWidth - innerWidth, main.scrollWidth - main.clientWidth, nav.scrollWidth - nav.clientWidth);
  });
  for (const name of ['Today', 'Courses', 'Library', 'Study', 'Notes', 'Record', 'Settings']) {
    await nav(name);
    await page.waitForTimeout(100);
    assert.ok((await overflow()) <= 0, `${name} overflows`);
  }
  await nav('Study');
  await page.goto(new URL('#/study?examples=1', page.url()).href);
  await page.getByRole('button', { name: 'Add example lesson' }).click();
  await page.getByRole('link', { name: 'The accounting equation', exact: true }).click();
  await page.getByTestId('teaching').waitFor();
  assert.ok((await overflow()) <= 0);
  await page.screenshot({ path: path.join(shots, 'phone-guided-teach.png') });
  await proceed('I already know this');
  await question().waitFor();
  assert.ok((await overflow()) <= 0);
  await page.screenshot({ path: path.join(shots, 'phone-guided-question.png'), fullPage: true });
});

test('no uncaught errors happened during the whole run', () => {
  assert.deepEqual(pageErrors, []);
});

test('a checkpoint left part-way says where it was left', async () => {
  /*
   * The place was always kept and the student was always brought back to it; it was simply never
   * said, so on the lesson a checkpoint in the middle looked exactly like one never opened and the
   * only way to find out was to open it.
   *
   * Built from scratch here rather than borrowing a checkpoint from the tests above, because this
   * one has to be genuinely half-finished and every checkpoint up there ends up mastered.
   */
  await nav('Study');
  await page.getByText('Write a lesson manually', { exact: true }).click();
  await page.getByLabel('Lesson title').fill('Half-finished lesson');
  await page.getByRole('button', { name: 'Create lesson' }).click();
  await page.getByRole('heading', { name: 'Half-finished lesson' }).waitFor();
  await page.getByRole('button', { name: 'Add checkpoint' }).click();
  await page.getByLabel('Checkpoint title').fill('Left in the middle');
  await page.getByLabel('The most important idea').fill('Something worth coming back to.');
  await page.getByLabel('What it means, in simple words').fill('A short idea, explained simply.');
  const only = page.locator('.editor-question').first();
  await only.getByLabel('Question', { exact: true }).fill('Which one is right?');
  await only.getByLabel(/Answer choices/).fill('The first\nThe second');
  await only.getByLabel(/Which choice is correct/).fill('1');
  // Without this the checkpoint saves but is not ready to study, and the session shows the
  // "still needs" screen instead of the teaching — which is the app being right, not wrong.
  await only.getByLabel('Why this is the answer').fill('Because the first one is the one that fits.');
  // A checkpoint is not ready to study without key points either: the explanation check is marked
  // against them, and without them there would be nothing to mark against.
  await page.getByLabel(/Key points a good explanation/).fill('It is the first one.');
  await page.getByRole('button', { name: 'Save checkpoint' }).click();
  await page.getByRole('heading', { name: 'Half-finished lesson' }).waitFor();
  assert.equal(await page.getByText('Still needs').count(), 0, 'the checkpoint is ready to study');

  // Start it, get as far as the question, and leave without answering.
  await page.getByRole('link', { name: 'Left in the middle', exact: true }).click();
  await throughTeaching();
  await question().waitFor();
  /*
   * Leave the way a student would mid-session: there is no "Back to lesson" button here, because
   * that one only appears once a checkpoint is mastered. Walking out through Study is the real
   * route, and it is the one worth testing.
   */
  await nav('Study');
  await page.getByRole('link', { name: 'Half-finished lesson', exact: true }).click();
  await page.getByRole('heading', { name: 'Half-finished lesson' }).waitFor();

  const where = page.locator('[data-testid^=left-off-]').first();
  await where.waitFor();
  assert.match(await where.textContent(), /Paused at question 1 of 1 · today/);
});

test('a half-typed answer survives the app being put in the background', async () => {
  /*
   * Leaving the screen already saved a draft, but a phone does not always leave politely: switch
   * apps and iOS can discard the page without React unmounting anything, taking the last fraction
   * of a second of typing with it. Hiding the page is the signal, and it is the one the note
   * editor has used for a while.
   *
   * Built from scratch with a short-answer question, because this needs something to type into
   * and the checkpoints above are multiple choice. An earlier version skipped itself when it
   * found no textbox, which is a test that reports green while checking nothing.
   */
  await nav('Study');
  await page.getByText('Write a lesson manually', { exact: true }).click();
  await page.getByLabel('Lesson title').fill('Backgrounded lesson');
  await page.getByRole('button', { name: 'Create lesson' }).click();
  await page.getByRole('heading', { name: 'Backgrounded lesson' }).waitFor();
  await page.getByRole('button', { name: 'Add checkpoint' }).click();
  await page.getByLabel('Checkpoint title').fill('Typing something');
  await page.getByLabel('The most important idea').fill('Worth not losing.');
  await page.getByLabel('What it means, in simple words').fill('A short idea, explained simply.');
  await page.locator('.editor-question select').first().selectOption('short');
  const only = page.locator('.editor-question').first();
  await only.getByLabel('Question', { exact: true }).fill('Say it in your own words.');
  await only.getByLabel('Why this is the answer').fill('Because that is what it means.');
  // A short-answer question needs something to mark against; Study Forge refuses to save without
  // one, and says so. Leaving it out is how this test first failed.
  await only.getByLabel(/Model answer/).fill('It means what the idea says it means.');
  await page.getByLabel(/Key points a good explanation/).fill('It means what it means.');
  await page.getByRole('button', { name: 'Save checkpoint' }).click();
  await page.getByRole('heading', { name: 'Backgrounded lesson' }).waitFor();
  assert.equal(await page.getByText('Still needs').count(), 0, 'the checkpoint is ready to study');

  await page.getByRole('link', { name: 'Typing something', exact: true }).click();
  await throughTeaching();
  await question().waitFor();
  const box = question().getByRole('textbox');
  await box.waitFor();

  const typed = 'Half a thought I had not finished';
  await box.fill(typed);

  // Backgrounded without leaving the screen: no unmount, no navigation.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(300);

  await page.reload();
  await question().waitFor();
  assert.equal(await question().getByRole('textbox').inputValue(), typed, 'what was typed is still there');
});

test('questions missed in a lesson can become flashcards', async () => {
  await open('missed-cards');
  await page.getByRole('heading').first().waitFor();
  await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('study-forge');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(['lessons', 'checkpoints', 'checkpointProgress'], 'readwrite');
      tx.objectStore('lessons').put({ id: 'l1', title: 'Cells', courseId: null, createdAt: 1, updatedAt: 1 });
      const question = (id, prompt) => ({ id, kind: 'short', prompt, options: [], correctOption: null, accepted: [], modelAnswer: 'Mitochondria', explanation: 'It releases energy.', idea: '' });
      tx.objectStore('checkpoints').put({ id: 'c1', lessonId: 'l1', title: 'Organelles', order: 0, teaching: { intro: 'Cells have parts.', meaning: '', why: '', parts: [], example: '', walkthrough: [], keyIdea: '' }, questions: [question('q1', 'What makes energy?'), question('q2', 'Never missed?')], explainPrompt: '', keyPoints: [], reteach: [], sourceNote: '', materialId: null, createdAt: 1 });
      tx.objectStore('checkpointProgress').put({ checkpointId: 'c1', status: 'needs-review', teachingFinished: true, teachingSkipped: false, stage: 'practice', answers: [{ attemptId: 'a', questionId: 'q1', answer: 'nucleus', correct: false, at: 2 }], misses: {}, reteachCount: 0, explanations: [], draft: '', lastStudiedAt: 2, masteredAt: null });
      tx.oncomplete = () => { db.close(); resolve(); };
    };
  }));
  await page.goto(URL_BASE + '#/study/lessons/l1');
  await page.reload();
  const offer = page.getByTestId('missed-cards');
  await offer.getByRole('button', { name: 'Make a flashcard from what you missed' }).click();
  await offer.getByRole('link', { name: 'Review them' }).waitFor();
  await page.setViewportSize({ width: 375, height: 800 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({ path: path.join(shots, 'lesson-missed.png'), fullPage: true });
});
