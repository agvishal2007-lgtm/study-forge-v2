const assert = require('node:assert/strict');
const { test } = require('node:test');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const port = Number(process.env.MULTI_STUDY_ROWS_PORT || 4617);
const base = 'http://localhost:' + port + '/';

test('combined outputs save separate origins and never assign a link to unlinked pasted text', async (t) => {
  const server = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort',
    ...(process.env.MULTI_STUDY_DIST ? ['--outDir', process.env.MULTI_STUDY_DIST] : [])], { stdio: 'ignore', detached: true });
  t.after(() => { if (server.pid) try { process.kill(-server.pid); } catch {} });
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(base)).ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 125));
  }
  assert.ok(ready, 'preview started');
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await returningStudent(context);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(base + '#/notes');
  await page.getByRole('heading', { name: 'Notes', level: 1, exact: true }).waitFor();
  await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('study-forge');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('notes', 'readwrite');
      const now = Date.now();
      tx.objectStore('notes').put({ id: 'class-review', title: 'Biology class notes', body: 'Plants use chlorophyll to capture energy for photosynthesis.', courseId: null, topicId: null, materialId: null, createdAt: now, updatedAt: now });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  }));
  const reading = 'Certain bacteria transform atmospheric nitrogen into usable compounds.';
  await page.goto(base + '#/library');
  await page.getByTestId('file-input').setInputFiles({ name: 'Field notes.txt', mimeType: 'text/plain', buffer: Buffer.from(reading) });
  const filePath = (await page.getByRole('link', { name: 'Field notes.txt', exact: true }).getAttribute('href')).slice(1);
  assert.match(filePath, /^\/files\/[a-z0-9-]+$/i);
  const originalNote = '/notes/class-review';
  const pasted = 'Aquatic organisms can survive in unusually acidic environments.';
  const prepare = async (output, title) => {
    await page.goto(base + '#/study/create');
    await page.getByTestId('study-source-picker').locator('summary').click();
    await page.getByRole('heading', { name: 'Create from study materials', exact: true }).waitFor();
    await page.getByRole('checkbox', { name: 'Biology class notes', exact: true }).check();
    await page.getByRole('checkbox', { name: 'Field notes.txt', exact: true }).check();
    await page.getByText('Add pasted text or a web excerpt', { exact: true }).click();
    await page.getByLabel('Text to study').fill(pasted);
    await page.getByLabel('What do you want to make?').selectOption(output);
    await page.getByLabel('Title (optional)').fill(title);
    await page.getByRole('button', { name: 'Preview from selected sources' }).click();
    await page.getByRole('heading', { name: / preview$/, level: 2 }).waitFor();
  };
  await prepare('notes', 'Combined notes check');
  await page.getByRole('button', { name: 'Save study notes', exact: true }).click();
  await page.waitForURL(/#\/notes\/(?!class-review)[^/?]+$/);
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const savedNote = page.getByTestId('note-view');
  assert.equal(await savedNote.getByRole('link', { name: 'Open source note', exact: true }).getAttribute('href'), '#' + originalNote);
  assert.equal(await savedNote.getByRole('link', { name: 'Open source file', exact: true }).getAttribute('href'), '#' + filePath);
  await savedNote.getByText('Pasted text (no original link provided).', { exact: true }).waitFor();

  await prepare('cards', 'Mixed materials deck');
  await page.getByRole('button', { name: 'Save flashcards', exact: true }).click();
  await page.getByRole('heading', { name: 'Mixed materials deck', level: 1, exact: true }).waitFor();
  let rows = page.getByTestId('card-row');
  assert.equal(await rows.filter({ hasText: 'capture energy' }).getByRole('link', { name: 'Open source note', exact: true }).getAttribute('href'), '#' + originalNote);
  assert.equal(await rows.filter({ hasText: 'transform atmospheric' }).getByRole('link', { name: 'Open source file', exact: true }).getAttribute('href'), '#' + filePath);
  assert.equal(await rows.filter({ hasText: 'Aquatic organisms' }).getByRole('link').count(), 0);

  await prepare('quiz', 'Mixed materials quiz');
  await page.getByRole('button', { name: 'Save practice quiz', exact: true }).click();
  await page.getByRole('heading', { name: 'Mixed materials quiz', level: 1, exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: /Open source note/ }).getAttribute('href'), '#' + originalNote);
  assert.equal(await page.getByRole('link', { name: /Open source file/ }).getAttribute('href'), '#' + filePath);
  const quizId = new URL(page.url()).hash.split('/').at(-1);

  await prepare('exam', 'Mixed materials exam');
  await page.getByRole('button', { name: 'Save and start test', exact: true }).click();
  await page.waitForURL(/#\/exams\/run$/);
  await page.getByRole('heading', { name: 'Mock exam', level: 1, exact: true }).waitFor();
  const sources = await page.evaluate(quiz => new Promise((resolve, reject) => {
    const request = indexedDB.open('study-forge');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(['meta', 'practiceQuestions'], 'readonly');
      const exam = tx.objectStore('meta').get('examInProgress');
      const questions = tx.objectStore('practiceQuestions').getAll();
      tx.oncomplete = () => {
        db.close();
        resolve({ examName: exam.result.name, quiz: questions.result.filter(question => question.setId === quiz).map(question => question.source).sort(),
          exam: questions.result.filter(question => exam.result.questionIds.includes(question.id)).map(question => question.source).sort() });
      };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  }), quizId);
  assert.equal(sources.examName, 'Mixed materials exam');
  assert.deepEqual(sources.quiz, ['', filePath, originalNote].sort());
  assert.deepEqual(sources.exam, ['', filePath, originalNote].sort());
});
