const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const questions = [
  ['a', 'bio', 'Cell membranes & transport'],
  ['b', 'bio', 'Cell membranes & transport'],
  ['c', 'bio', 'Cell membranes & transport'],
  ['d', 'bio', 'Osmosis'],
  ['e', 'bio', 'Organelles'],
  ['f', 'chem', 'Cell membranes & transport'],
].map(([id, setId, topic]) => ({ id, setId, topic, prompt: `Practice question ${id}`, kind: 'definition', options: [],
  correctOption: null, accepted: ['Answer'], modelAnswer: 'Answer', explanation: '', source: '', createdAt: 1, updatedAt: 1 }));
const attempts = [
  ['wrong-then-fixed', 'a', 'bio', 'wrong', 1],
  ['fixed', 'a', 'bio', 'correct', 2],
  ['partial', 'b', 'bio', 'partial', 3],
  ['wrong-set', 'd', 'chem', 'correct', 4],
  ['complete', 'e', 'bio', 'correct', 5],
  ['obsolete', 'gone', 'bio', 'wrong', 6],
].map(([id, questionId, setId, result, at]) => ({ id, questionId, setId, result, at, sessionId: 'session', answer: 'Answer', selfChecked: false, confidence: null, updatedAt: at }));

test('reports gaps, no evidence, and successes from latest question attempts without double-counting', async () => {
  const { examTopicGaps, examTopicPracticePath } = await import('../src/data/examTopicGaps.ts');
  const gaps = examTopicGaps(questions.filter(q => q.setId === 'bio'), attempts, q => q.topic);
  assert.deepEqual(gaps, [
    { label: 'Cell membranes & transport', status: 'needs-practice', total: 3, answered: 2, correct: 1, notFullyCorrect: 1, unattempted: 1 },
    { label: 'Osmosis', status: 'unpracticed', total: 1, answered: 0, correct: 0, notFullyCorrect: 0, unattempted: 1 },
    { label: 'Organelles', status: 'reviewed', total: 1, answered: 1, correct: 1, notFullyCorrect: 0, unattempted: 0 },
  ]);
  assert.deepEqual(examTopicGaps([], attempts, q => q.topic), []);
  const url = new URL(examTopicPracticePath('A/B & C', 'course-1'), 'http://localhost');
  assert.equal(url.pathname, '/practice/session');
  assert.equal(url.searchParams.get('mode'), 'topic');
  assert.equal(url.searchParams.get('topic'), 'A/B & C');
  assert.equal(url.searchParams.get('course'), 'course-1');
});

test('Exam Hall topic evidence reflects the selected course and opens correctly scoped practice on a phone', async () => {
  const url = 'http://localhost:4586/';
  const server = spawn('node', ['node_modules/vite/bin/vite.js', 'preview', '--port', '4586', '--strictPort',
    ...(process.env.SF_EXAM_GAPS_DIST ? ['--outDir', process.env.SF_EXAM_GAPS_DIST] : [])], {
    stdio: 'ignore',
  });
  let browser;
  try {
    let ready = false;
    for (let index = 0; index < 70; index++) {
      try { if ((await fetch(url)).ok) { ready = true; break; } } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal(ready, true, 'preview server starts');
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 360, height: 800 }, serviceWorkers: 'block' });
    await returningStudent(context);
    const page = await context.newPage();
    await page.goto(url + '#/exams');
    const section = page.getByTestId('exam-topic-gaps');
    await section.getByText('No saved questions in this view yet.', { exact: false }).waitFor();
    const courses = ['Biology', 'Chemistry'].map((name, position) => ({ id: name.toLowerCase(), name,
      code: '', color: 'blue', term: '', position, status: 'active', statusAt: 1, createdAt: 1, updatedAt: 1 }));
    const sets = [{ id: 'bio', courseId: 'biology' }, { id: 'chem', courseId: 'chemistry' }].map(set => ({
      ...set, name: set.id, topicId: null, createdAt: 1, updatedAt: 1,
    }));
    await page.evaluate(({ courses, sets, questions, attempts }) => new Promise((resolve, reject) => {
      const open = indexedDB.open('study-forge');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction(['courses', 'practiceSets', 'practiceQuestions', 'practiceAttempts'], 'readwrite');
        for (const [store, rows] of Object.entries({ courses, practiceSets: sets, practiceQuestions: questions, practiceAttempts: attempts })) {
          for (const row of rows) tx.objectStore(store).put(row);
        }
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      };
    }), { courses, sets, questions, attempts });
    await page.reload();
    await section.getByText('2 of 4 answered · 1 correct · 1 not fully correct · 2 unanswered').waitFor();
    await page.locator('.exam-course select').selectOption('biology');
    await section.getByText('2 of 3 answered · 1 correct · 1 not fully correct · 1 unanswered').waitFor();
    await section.getByRole('heading', { name: 'Not practiced (1)' }).waitFor();
    await section.getByRole('heading', { name: 'Reviewed (1)' }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const action = section.getByRole('link', { name: 'Practice this topic: Cell membranes & transport' });
    assert.ok((new URL(await action.getAttribute('href'), url).hash).includes('course=biology'));
    await action.click();
    await page.getByRole('heading', { name: /Practice question [abc]/ }).waitFor();
    await page.getByText(/3 left/).waitFor();
    await context.close();
  } finally {
    await browser?.close();
    server.kill();
  }
});
