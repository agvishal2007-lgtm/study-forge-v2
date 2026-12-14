const { revealCourseForm } = require('./workspace-navigation.cjs');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const port = process.env.STUDY_WRITING_PORT || '4269';
const url = 'http://localhost:' + port + '/';
let server;
let browser;
let context;
let page;
const errors = [];

before(async () => {
  server = spawn('npx', ['vite', 'preview', '--outDir', process.env.STUDY_WRITING_DIST || 'dist', '--port', port, '--strictPort'], { stdio: 'ignore', detached: true });
  for (let attempt = 0; attempt < 100; attempt++) {
    try { if ((await fetch(url)).ok) break; } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await returningStudent(context);
  await context.addInitScript(() => {
    window.spoken = [];
    class TestUtterance {
      constructor(text) { this.text = text; }
    }
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: TestUtterance });
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => [{ localService: true, lang: 'en-US', default: true }],
        cancel: () => {},
        speak: (utterance) => { window.spoken.push(utterance.text); setTimeout(() => utterance.onend?.(), 0); },
      },
    });
  });
  page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', (error) => errors.push(error.message));
});

after(async () => {
  await browser?.close();
  if (server?.pid) process.kill(-server.pid, 'SIGTERM');
  assert.deepEqual(errors, []);
});

const openSummary = async (name) => {
  const summary = page.locator('summary').filter({ hasText: name });
  await summary.waitFor();
  const details = summary.locator('..');
  if ((await details.getAttribute('open')) === null) await summary.press('Enter');
  await details.and(page.locator('details[open]')).waitFor();
};
const read = async () => {
  await page.evaluate(() => { window.spoken = []; });
  await page.getByRole('button', { name: 'Read aloud', exact: true }).click();
  await page.waitForFunction(() => window.spoken.length > 0);
  return page.evaluate(() => window.spoken.join(' '));
};

test('writing tools stay with their note, and read aloud uses the note text', async () => {
  await page.goto(url + '#/notes');
  await page.getByRole('button', { name: 'New note', exact: true }).first().click();
  await page.getByLabel('Title', { exact: true }).fill('Market essay');
  await page.locator('textarea.note-body').fill('## Price changes\n- Demand can shift.\n- We utilize two examples.\n\nInflation is a {{rise in prices}}.');
  await page.getByTestId('save-status').getByText('Saved', { exact: true }).waitFor();
  assert.match(await read(), /Demand can shift/);

  await page.getByRole('link', { name: 'Check my writing', exact: true }).click();
  // The note's words are already in the box, without its marks.
  await page.waitForFunction(() => /Demand can shift/.test(document.querySelector('.rubric-draft-form textarea')?.value ?? ''));
  await page.getByRole('link', { name: 'Track its claims, sources and revisions' }).click();
  await openSummary('Rubric checklist');
  await page.getByLabel('Requirement', { exact: true }).fill('Explain the demand shift');
  await page.getByLabel('Where your draft meets it').fill('Connect the leftward shift to a drop in income.');
  await page.getByRole('button', { name: 'Add rubric item' }).click();
  const rubricItem = page.getByRole('checkbox', { name: 'Explain the demand shift' });
  await rubricItem.click();
  await rubricItem.and(page.locator(':checked')).waitFor();

  await openSummary('Claim-to-source tracker');
  await page.getByLabel('Claim', { exact: true }).fill('Demand shifted after the policy change.');
  await page.getByLabel('Source or citation').fill('Course reading, chapter 2');
  await page.getByLabel('Page, section, or timestamp').fill('p. 32');
  await page.getByRole('button', { name: 'Add claim' }).click();
  await page.getByText('p. 32', { exact: true }).waitFor();

  await openSummary('Revision log');
  await page.getByLabel('What changed').fill('Replaced the general example');
  await page.getByLabel('Why you changed it').fill('The new example has a source.');
  await page.getByRole('button', { name: 'Log revision' }).click();
  await page.getByRole('listitem').filter({ hasText: 'The new example has a source.' }).waitFor();

  await page.reload();
  await openSummary('Rubric checklist');
  assert.equal(await page.getByRole('checkbox', { name: 'Explain the demand shift' }).isChecked(), true);
  await openSummary('Claim-to-source tracker');
  await page.getByText('Course reading, chapter 2', { exact: true }).waitFor();
  await openSummary('Revision log');
  await page.getByText('Replaced the general example', { exact: true }).waitFor();
  await openSummary('Word-choice checker');
  await page.getByText('use, apply, put to work', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), true);
});

test('note headings make flashcards and cloze answers stay hidden until revealed', async () => {
  await page.getByRole('link', { name: 'Back to draft' }).click();
  await page.getByRole('link', { name: 'Use note outline', exact: true }).click();
  await openSummary('Preview cards from this note');
  await page.getByText(/Price changes → Demand can shift/).waitFor();
  await page.getByText(/Inflation is a _____.*rise in prices/).waitFor();
  await page.getByRole('button', { name: 'Add these 2 cards' }).click();
  await page.getByRole('heading', { name: 'Market essay · Flashcards', exact: true }).waitFor();
  const practice = page.getByRole('link', { name: 'Practice all' });
  await practice.click();
  const card = page.getByTestId('flashcard');
  await card.waitFor();
  const spoken = await read();
  const revealed = await card.getByTestId('card-back').count();
  assert.equal(revealed, 0);
  assert.doesNotMatch(spoken, /rise in prices|Demand can shift/);
});

test('outline questions and cloze answers produce ordinary study cards', async () => {
  const { parseOutlineCards } = await import('../src/data/studyImports.ts');
  assert.deepEqual(parseOutlineCards('Q: What is liquidity?\nA: Ease of converting something to cash.\nAn asset is a {{resource}}.').items, [
    { front: 'What is liquidity?', back: 'Ease of converting something to cash.' },
    { front: 'An asset is a _____.', back: 'resource' },
  ]);
});

test('lesson imports preserve teaching, assessment, and checkpoint order', async () => {
  await page.goto(url + '#/study');
  await page.getByRole('link', { name: 'Import a lesson', exact: true }).click();
  await openSummary('Preview the lesson');
  await page.getByLabel('Lesson title').fill('Microeconomics lesson');
  await page.getByRole('textbox', { name: 'List of checkpoints to import' }).fill([
    '## Opportunity cost', 'Teaching: A choice can have a cost.', 'It is the next best alternative.', 'Example: Wages from a missed shift.',
    'Key points:', '- The next best alternative', 'Explain: What did you give up?', 'Practice:', 'Q: What is given up?', 'A: The next best alternative.',
    '## Marginal thinking', 'The extra cost and benefit of the next unit.',
  ].join('\n'));
  await page.getByText(/Opportunity cost · A choice can have a cost[\s\S]*next best alternative/).waitFor();
  await page.getByRole('button', { name: 'Save lesson', exact: true }).click();
  await page.getByRole('heading', { name: 'Microeconomics lesson', exact: true }).waitFor();
  await page.getByText('1 practice question', { exact: true }).waitFor();
  await page.getByRole('link', { name: 'Opportunity cost', exact: true }).click();
  await page.getByText(/A choice can have a cost/).waitFor();
});

test('an imported test starts a timed mock exam with its answers hidden', async () => {
  await page.goto(url + '#/exams');
  await page.getByRole('link', { name: 'Import a practice test' }).click();
  await openSummary('Preview the practice test');
  await page.getByLabel('Mock exam title').fill('Economics practice test');
  await page.getByRole('textbox', { name: 'List of questions to import' }).fill('1. What does GDP measure?\nA) Prices\nB) Total output\nC) Interest rates\nAnswer: B');
  await page.getByText('What does GDP measure? · Total output', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Save and start exam' }).click();
  await page.getByRole('heading', { name: 'Mock exam', exact: true }).waitFor();
  await page.getByRole('timer', { name: 'Time left' }).waitFor();
  assert.equal(await page.getByText('Answer: B', { exact: true }).count(), 0);
  await page.goto(url + '#/exams/import');
  await openSummary('Preview the practice test');
  await page.getByLabel('Mock exam title').fill('Second test');
  await page.getByRole('textbox', { name: 'List of questions to import' }).fill('Q: Define inflation.\nA: Rising prices.');
  await page.getByRole('button', { name: 'Save and start exam' }).click();
  await page.getByRole('alert').getByText(/Finish or exit your current exam first/).waitFor();
  await page.goto(url + '#/exams/run');
  await page.getByRole('button', { name: 'Quit without saving' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Quit without saving' }).click();
  await page.waitForURL('**/#/exams');
});

test('a confirmed focus block starts a break and counts toward the study streak', async () => {
  const focusPage = await context.newPage();
  focusPage.setDefaultTimeout(10000);
  await focusPage.clock.install({ time: new Date('2026-11-04T16:00:00Z') });
  await focusPage.goto(url + '#/study/focus');
  await focusPage.getByLabel('Focus minutes').fill('1');
  await focusPage.getByLabel('Break minutes').fill('1');
  await focusPage.getByLabel('Focus task').fill('Read the demand chapter');
  await focusPage.getByRole('button', { name: 'Start focus' }).click();
  await focusPage.getByRole('button', { name: 'Pause', exact: true }).click();
  await focusPage.getByRole('button', { name: 'Resume', exact: true }).waitFor();
  await focusPage.reload();
  await focusPage.getByRole('button', { name: 'Resume', exact: true }).click();
  await focusPage.getByRole('button', { name: 'Pause', exact: true }).waitFor();
  await focusPage.clock.fastForward(61000);
  await focusPage.getByRole('button', { name: 'Log focus and start break' }).click();
  await focusPage.getByRole('heading', { name: 'Break', exact: true }).waitFor();
  await focusPage.getByText('2026-11-04 · 1 minute', { exact: true }).waitFor();
  await focusPage.goto(url + '#/progress');
  await focusPage.getByTestId('streak-summary').getByText(/streak is 1 day/).waitFor();
  await focusPage.close();
});

test('GPA is weighted by credits and the formula sheets can be searched', async () => {
  await page.goto(url + '#/courses/gpa');
  const first = page.getByRole('group', { name: 'Course 1', exact: true });
  await first.getByLabel('Credits').fill('3');
  await first.getByLabel('Letter grade').selectOption('A');
  await page.getByRole('button', { name: 'Add course to estimate' }).click();
  const second = page.getByRole('group', { name: 'Course 2', exact: true });
  await second.getByLabel('Credits').fill('4');
  await second.getByLabel('Letter grade').selectOption('B');
  await page.getByRole('status').getByText('3.43', { exact: true }).waitFor();
  await page.getByRole('checkbox', { name: 'Include an existing GPA' }).check();
  await page.getByLabel('Existing GPA', { exact: true }).fill('2.5');
  await page.getByLabel('Credits in existing GPA').fill('8');
  await page.getByRole('status').getByText('2.93', { exact: true }).waitFor();
  await page.goto(url + '#/study/reference');
  await page.getByRole('searchbox', { name: 'Find a formula or unit' }).fill('temperature');
  await page.getByText('20 °C = 68 °F', { exact: false }).waitFor();
  assert.equal(await page.getByText('Rectangle area', { exact: true }).count(), 0);
});

test('the study plan keeps the student’s own blocks, and prints without its controls', async () => {
  // The old address still works, now that printing is one button on the study plan.
  await page.goto(url + '#/calendar/print-study-plan?date=2026-11-04');
  await page.getByRole('heading', { name: 'Study plan', exact: true }).waitFor();
  await openSummary('Add my own study time');
  await page.getByLabel('What to study').fill('Review practice questions');
  await page.getByLabel('Starts').fill('14:00');
  await page.getByLabel('Ends').fill('14:30');
  await page.getByRole('button', { name: 'Add study time' }).click();
  const sheet = page.getByRole('region', { name: 'Your study plan, day by day' });
  await sheet.getByRole('link', { name: 'Review practice questions', exact: true }).waitFor();
  assert.equal(await sheet.getByRole('heading', { level: 3 }).count(), 7);
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.getByRole('button', { name: 'Print', exact: true }).isVisible(), false);
  assert.equal(await sheet.getByText('Review practice questions', { exact: true }).isVisible(), true);
  const pdf = await page.pdf();
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  await page.emulateMedia({ media: 'screen' });
});

test('reading excerpts preview cloze cards, save only on confirmation, and keep their source', async () => {
  await page.goto(url + '#/cards');
  await page.getByRole('link', { name: 'Make flashcards from a reading' }).click();
  await page.getByRole('heading', { name: 'Make flashcards from a reading' }).waitFor();
  await openSummary('Preview cards from this reading');
  await page.getByLabel('Deck title').fill('Reading: History');
  await page.getByLabel('List of cards to import').fill('Early farmers used irrigation to carry water to their communities.');
  await page.getByText(/Found 1 card/).waitFor();
  await page.getByText(/_____.*communities|_____.*→ communities/).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Add this card' }).isDisabled(), true);
  await page.getByLabel(/Reading source/).fill('https://example.edu/history?key=private#chapter');
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  assert.equal(await page.getByText('Reading: History', { exact: true }).count(), 0);

  await page.getByRole('link', { name: 'Make flashcards from a reading' }).click();
  await openSummary('Preview cards from this reading');
  await page.getByLabel('Deck title').fill('Reading: History');
  await page.getByLabel(/Reading source/).fill('https://example.edu/history?key=private#chapter');
  await page.getByLabel('List of cards to import').fill('Early farmers used irrigation to carry water to their communities.');
  await page.getByRole('button', { name: 'Add this card' }).click();
  await page.getByRole('heading', { name: 'Reading: History' }).waitFor();
  await page.reload();
  assert.equal(await page.getByRole('link', { name: 'Open reading source' }).getAttribute('href'), 'https://example.edu/history');
});

test('reading note and quiz rules preserve exact excerpts, avoid invented answers, and clean their sources', async () => {
  const { draftStudyNote, draftReadingQuiz, readingReference, writeStudyNote } = await import('../src/data/readingMaterials.ts');
  const quote = 'An irrigation system carries water from rivers to surrounding farmland.';
  const note = draftStudyNote(`## Water systems\n- ${quote}\n- ${quote}\nToo short.\n`);
  assert.deepEqual(note.items, [{ heading: 'Water systems', text: quote }]);
  assert.equal(readingReference('https://example.edu/unit?secret=1#p1', ''), 'https://example.edu/unit');
  assert.equal(readingReference('http://example.edu', 'Book source'), '');
  assert.equal(readingReference('', '  Textbook   Chapter 2 '), 'Textbook Chapter 2');
  assert.equal(writeStudyNote(note.items, 'Textbook Chapter 2'), `Reading source: Textbook Chapter 2\n## Study excerpts\n### Water systems\n- ${quote}`);
  const quiz = draftReadingQuiz(quote);
  assert.equal(quiz.items.length, 1);
  assert.equal(quiz.items[0].prompt.replace('_____', quiz.items[0].modelAnswer), quote);
  assert.deepEqual(quiz.items[0].accepted, [quiz.items[0].modelAnswer]);
  const short = draftReadingQuiz('Q: Where does the water come from?\nA: A river or a reservoir.');
  assert.deepEqual(short.items.map(({ kind, accepted, modelAnswer }) => [kind, accepted, modelAnswer]), [['short', [], 'A river or a reservoir.']]);
  const headingQuestion = draftReadingQuiz(`## Irrigation\n- ${quote}`).items[0];
  assert.equal(headingQuestion.prompt, 'What does the reading say about “Irrigation”?');
  assert.equal(headingQuestion.modelAnswer, quote);
  assert.equal(draftStudyNote('t'.repeat(16020)).items.length, 0);
  assert.equal(draftReadingQuiz('t'.repeat(16020)).items.length, 0);
});

test('reading notes retain reviewed excerpts and their original link after saving and reopening', async () => {
  await page.goto(url + '#/notes');
  await openSummary('Make notes from class material');
  await page.getByRole('link', { name: 'Paste an excerpt or upload a readable file' }).click();
  await openSummary('Preview study notes from this reading');
  await page.getByLabel('Note title').fill('Water systems study notes');
  await page.getByLabel(/Reading source/).fill('https://example.edu/history/water?token=secret#page');
  const reading = '## Irrigation\nEarly farmers used irrigation to carry water to their communities.';
  await page.getByLabel('List of excerpts to import').fill(reading);
  await page.getByText('Irrigation — Early farmers used irrigation to carry water to their communities.').waitFor();
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  assert.equal(await page.getByRole('link', { name: 'Water systems study notes', exact: true }).count(), 0);
  await openSummary('Make notes from class material');
  await page.getByRole('link', { name: 'Paste an excerpt or upload a readable file' }).click();
  await openSummary('Preview study notes from this reading');
  await page.getByLabel('Note title').fill('Water systems study notes');
  await page.getByLabel(/Reading source/).fill('https://example.edu/history/water?token=secret#page');
  await page.getByLabel('List of excerpts to import').fill(reading);
  await page.getByLabel('What do you want to make?').selectOption('quiz');
  assert.equal(await page.getByLabel('List of questions to import').inputValue(), reading);
  await page.getByLabel('What do you want to make?').selectOption('notes');
  await page.getByRole('button', { name: 'Save study note' }).click();
  await page.getByRole('link', { name: 'Open reading source' }).waitFor();
  await page.reload();
  assert.equal(await page.getByRole('link', { name: 'Open reading source' }).getAttribute('href'), 'https://example.edu/history/water');
  assert.equal(await page.getByLabel('Title', { exact: true }).inputValue(), 'Water systems study notes');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.getByText('Early farmers used irrigation to carry water to their communities.', { exact: true }).waitFor();
});

test('a reading file creates a real practice quiz with hidden answers and a saved source label', async () => {
  await page.goto(url + '#/practice');
  await page.getByRole('link', { name: 'Make a practice quiz from a reading' }).click();
  await openSummary('Preview quiz questions from this reading');
  const reading = 'Early farmers used irrigation to carry water to their communities.';
  await page.getByLabel('Quiz title').fill('Water systems reading quiz');
  await page.getByTestId('outline-import').locator('input[type=file]').setInputFiles({
    name: 'chapter-one.txt', mimeType: 'text/plain', buffer: Buffer.from(reading),
  });
  await page.getByText(/_____.*Answer: communities/).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Save practice quiz' }).isDisabled(), true);
  await page.getByLabel(/Source name/).fill('History chapter one, page 14');
  await page.getByRole('button', { name: 'Save practice quiz' }).click();
  await page.getByRole('heading', { name: 'Water systems reading quiz' }).waitFor();
  await page.reload();
  await page.getByRole('link', { name: 'Start practice' }).click();
  await page.getByTestId('practice-question').getByRole('heading', { name: /_____.*\.$/ }).waitFor();
  assert.equal(await page.getByText('communities', { exact: true }).count(), 0);
  await page.getByLabel('Your answer', { exact: true }).fill('communities');
  await page.getByRole('button', { name: 'Submit answer' }).click();
  const result = page.getByTestId('practice-feedback');
  assert.equal(await result.getAttribute('data-result'), 'correct');
  await result.getByText('Source: History chapter one, page 14', { exact: true }).waitFor();
});

test('a saved class note makes source-linked cards, a quiz, study guide and timed test without copying', async () => {
  await page.goto(url + '#/courses');
  await revealCourseForm(page);
  await page.getByLabel('Course name').fill('Science lab');
  await page.getByRole('button', { name: 'Create course', exact: true }).click();
  await page.getByRole('heading', { name: 'Science lab', exact: true }).waitFor();
  const courseId = page.url().split('/').at(-1);
  await page.getByRole('region', { name: 'Notes', exact: true }).getByRole('button', { name: 'New note', exact: true }).click();
  await page.getByLabel('Title', { exact: true }).fill('Class notes on water');
  const body = 'Early farmers used irrigation to carry water to their communities.';
  await page.locator('textarea.note-body').fill(body);
  await page.getByTestId('save-status').getByText('Saved', { exact: true }).waitFor();
  const make = page.getByRole('link', { name: 'Make study materials', exact: true });
  assert.match(await make.getAttribute('href'), /^#\/study\/create\?note=[A-Za-z0-9_-]+$/);
  const touchTarget = await make.boundingBox();
  assert.ok(touchTarget.height >= 44, 'main study action is a full-sized button');
  assert.equal(await make.evaluate(el => getComputedStyle(el).textDecorationLine), 'none');
  await make.click();
  await page.getByRole('heading', { name: 'Create from study materials', exact: true }).waitFor();
  assert.equal(await page.getByTestId('study-source-selection').innerText(), '1 source selected');
  const outputs = page.getByRole('radiogroup', { name: 'What do you want to make?', exact: true });
  for (const value of ['notes', 'cards', 'quiz', 'podcast']) {
    assert.equal(await outputs.locator(`input[value="${value}"]`).count(), 1);
  }
  await page.goBack();
  const href = await page.getByRole('link', { name: 'Use note outline', exact: true }).getAttribute('href');
  assert.match(href, /note=[A-Za-z0-9_-]+$/);
  const noteId = href.split('note=')[1];
  const noteHref = '#/notes/' + noteId;
  await page.getByRole('link', { name: 'Use note outline', exact: true }).click();
  await openSummary('Preview cards from this note');
  assert.equal(await page.getByLabel('File under').inputValue(), courseId);
  assert.equal(await page.getByLabel('List of cards to import').getAttribute('readonly'), '');
  await page.getByText(/_____.*communities/).waitFor();
  await page.getByRole('button', { name: 'Add this card' }).click();
  assert.equal(await page.getByRole('link', { name: 'Open source note' }).getAttribute('href'), noteHref);
  await page.getByRole('link', { name: 'Open source note' }).click();

  await page.getByRole('link', { name: 'Use note outline' }).click();
  await page.getByLabel('What do you want to make?').selectOption('quiz');
  await openSummary('Preview quiz questions from this note');
  assert.equal(await page.getByLabel('File under').inputValue(), courseId);
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await page.getByRole('link', { name: 'Use note outline' }).click();
  await page.getByLabel('What do you want to make?').selectOption('quiz');
  await openSummary('Preview quiz questions from this note');
  await page.getByRole('button', { name: 'Save practice quiz' }).click();
  await page.getByRole('heading', { name: 'Class notes on water · Practice quiz' }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Open source note' }).getAttribute('href'), noteHref);
  await page.getByRole('link', { name: 'Open source note' }).click();

  await page.getByRole('link', { name: 'Use note outline' }).click();
  await page.getByLabel('What do you want to make?').selectOption('notes');
  await openSummary('Preview study notes from this note');
  await page.getByRole('button', { name: 'Save study note' }).click();
  assert.equal(await page.getByRole('link', { name: 'Open source note' }).getAttribute('href'), noteHref);
  await page.getByRole('link', { name: 'Open source note' }).click();
  await page.waitForFunction(expected => document.querySelector('textarea.note-body')?.value === expected, body);

  await page.getByRole('link', { name: 'Use note outline' }).click();
  await page.getByLabel('What do you want to make?').selectOption('exam');
  await openSummary('Preview the practice test');
  await page.getByLabel('Time limit').selectOption('15');
  await page.getByText(/_____.*Answer: communities/).waitFor();
  await page.getByRole('button', { name: 'Save and start exam' }).click();
  await page.getByRole('heading', { name: 'Mock exam', exact: true }).waitFor();
  await page.getByRole('timer', { name: 'Time left' }).waitFor();
  assert.equal(await page.getByText('communities', { exact: true }).count(), 0);
  await page.getByLabel('Your answer', { exact: true }).fill('communities');
  await page.getByRole('button', { name: 'Finish exam' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Finish exam' }).click();
  await page.getByRole('heading', { name: 'Class notes on water · Practice test' }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Open source note' }).getAttribute('href'), noteHref);
});

test('saved Library text opens as the selected source and stays linked after conversion', async () => {
  await page.goto(url + '#/library');
  const content = 'Photosynthesis converts sunlight into usable chemical energy.';
  await page.getByTestId('file-input').setInputFiles({
    name: 'Photosynthesis handout.txt', mimeType: 'text/plain', buffer: Buffer.from(content),
  });
  const link = page.getByRole('link', { name: 'Photosynthesis handout.txt', exact: true });
  const fileHref = await link.getAttribute('href');
  const fileId = fileHref.split('/').at(-1);
  await page.getByRole('button', { name: 'Clear finished' }).click();
  await page.goto(url + '#/notes');
  await openSummary('Make notes from class material');
  await page.getByLabel('Saved source', { exact: true }).selectOption('file:' + fileId);
  assert.equal(await page.getByLabel('Saved source', { exact: true }).locator('option:checked').innerText(), 'Photosynthesis handout.txt');
  await page.getByRole('link', { name: 'Preview new notes' }).click();
  await page.waitForFunction(id => new URLSearchParams(location.hash.split('?')[1]).get('material') === id, fileId);
  await openSummary('Preview study notes from this file');
  assert.equal(await page.getByLabel('List of excerpts to import').inputValue(), content);
  await page.getByRole('button', { name: 'Save study note' }).click();
  assert.equal(await page.getByRole('link', { name: 'Open source file' }).getAttribute('href'), fileHref);
  await page.reload();
  assert.equal(await page.getByRole('link', { name: 'Open source file' }).getAttribute('href'), fileHref);
  await page.getByRole('link', { name: 'Open source file' }).click();
  await page.getByRole('heading', { name: 'Photosynthesis handout.txt', exact: true }).waitFor();
});

test('reading-to-flashcards has full-size actions on small phones and desktop', async () => {
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(url + '#/cards');
    const action = page.getByRole('link', { name: 'Make flashcards from a reading' });
    await action.waitFor();
    const entry = await action.evaluate(el => {
      const style = getComputedStyle(el);
      const button = el.getBoundingClientRect();
      const create = document.querySelector('[data-tour=new-deck]').getBoundingClientRect();
      return { height: button.height, gap: button.top - create.bottom, decoration: style.textDecorationLine,
        boundary: style.boxShadow };
    });
    assert.ok(entry.height >= 44 && entry.gap >= 12, `entry action has space at ${width}px`);
    assert.equal(entry.decoration, 'none');
    assert.notEqual(entry.boundary, 'none', 'the link has a visible button boundary');
    await action.click();
    const heading = page.getByRole('heading', { name: 'Make flashcards from a reading' });
    await heading.waitFor();
    const summary = page.locator('summary').filter({ hasText: 'Preview cards from this reading' });
    assert.ok((await summary.boundingBox()).height >= 44, `preview control fits at ${width}px`);
    await openSummary('Preview cards from this reading');
    const list = page.getByLabel('List of cards to import');
    const save = page.getByRole('button', { name: 'Add cards', exact: true });
    assert.ok((await save.boundingBox()).y > (await list.boundingBox()).y + (await list.boundingBox()).height,
      `save never overlaps the input at ${width}px`);
    assert.ok((await save.boundingBox()).height >= 44);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `no overflow at ${width}px`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
});
