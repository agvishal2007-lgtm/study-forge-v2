const { revealCourseForm } = require('./workspace-navigation.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { readFile } = require('node:fs/promises');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const base = 'http://localhost:4289/';
const pdfFormat = 'application/pdf';

test('a rubric keeps its original PDF in course Files with byte-for-byte download, while text-only changes stay separate', async () => {
  const outDir = process.env.SF_RUBRIC_TEST_DIST || 'dist';
  const server = spawn('npx', ['vite', 'preview', '--outDir', outDir, '--port', '4289', '--strictPort'], { stdio: 'ignore', detached: true });
  let browser;
  try {
    for (let attempt = 0; attempt < 100; attempt++) {
      try { if ((await fetch(base)).ok) break; } catch { /* starting */ }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await returningStudent(context);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '#/courses');
    await revealCourseForm(page);
    await page.getByLabel('Course name').fill('Quantitative methods');
    await page.getByRole('button', { name: 'Create course' }).click();
    await page.getByRole('heading', { name: 'Quantitative methods', exact: true }).waitFor();
    await page.goto(base + '#/planner/new');
    const course = page.getByRole('combobox', { name: 'Course', exact: true });
    const courseId = await course.selectOption({ label: 'Quantitative methods' }).then(ids => ids[0]);
    await page.getByLabel('Name', { exact: true }).fill('Sample report with rubrics');
    await page.getByLabel('Due date', { exact: true }).fill('2028-03-01');
    const instructions = 'Original directions must stay the same.';
    await page.getByPlaceholder('Pages 40 to 52, odd problems only').fill(instructions);
    await page.getByRole('button', { name: 'Save item' }).click();
    await page.getByRole('link', { name: 'Sample report with rubrics', exact: true }).click();
    const section = page.getByTestId('assignment-rubrics');
    const file = section.getByLabel('Choose a rubric file');
    const name = section.getByLabel('Rubric name');
    const note = section.getByRole('textbox', { name: 'Rubric text' });
    const save = section.getByRole('button', { name: 'Save rubric', exact: true });
    const restored = 'Screenshots 10 points. Explain your reasoning.';
    const stored = () => page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('study-forge');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        const tx = db.transaction(['plannerItems', 'materials'], 'readonly');
        const rows = store => new Promise((resolve, reject) => {
          const request = tx.objectStore(store).getAll();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        const [items, files] = await Promise.all([rows('plannerItems'), rows('materials')]);
        return { item: items.find(item => item.title === 'Sample report with rubrics'), files };
      } finally {
        db.close();
      }
    });
    const fixture = await context.newPage();
    await fixture.setContent('<p>' + restored + '</p>');
    const pdf = await fixture.pdf();
    await fixture.close();
    await note.fill('Do not overwrite this yet.');
    await file.setInputFiles({ name: 'Instructor rubric.pdf', mimeType: pdfFormat, buffer: pdf });
    const apply = section.getByRole('button', { name: 'Replace rubric text with file text' });
    await apply.waitFor();
    assert.equal(await note.inputValue(), 'Do not overwrite this yet.');
    assert.ok(await save.isDisabled());
    assert.deepEqual((await stored()).files, [], 'Preview makes no file writes');
    await apply.click();
    assert.equal(await note.inputValue(), restored);
    await note.fill(restored + '\nCite two sources.');
    await save.click();
    await section.getByText('Rubric saved to this assignment. The original PDF is in Files.').waitFor();
    const initial = await stored();
    assert.equal(initial.files.length, 1);
    assert.equal(initial.files[0].courseId, courseId);
    assert.equal(initial.files[0].topicId, null);
    assert.equal(initial.files[0].name, 'Instructor rubric.pdf');
    assert.equal(initial.item.rubrics[0].sourceMaterialId, initial.files[0].id);
    assert.deepEqual(initial.item.materialIds, [initial.files[0].id]);
    await name.fill('Presentation rubric');
    await note.fill(Array.from({ length: 1001 }, (_, i) => 'Row ' + i).join('\n'));
    await section.getByText(/exceeds 40,000 characters or 1,000/).waitFor();
    assert.ok(await save.isDisabled());
    await note.fill('Structure and citations: 25 points.');
    await save.click();
    await section.getByText('Rubric saved to this assignment.').waitFor();
    await file.setInputFiles({ name: 'Same PDF with a different filename.pdf', mimeType: pdfFormat, buffer: pdf });
    await section.getByRole('button', { name: 'Use extracted rubric text' }).click();
    await name.fill('Alternate interpretation of the same rubric');
    await save.click();
    await section.getByText('Rubric saved to this assignment. The original PDF is in Files.').waitFor();
    assert.equal((await stored()).files.length, 1, 'The same verified bytes are not copied twice');
    await page.reload();
    await section.getByText('Instructor rubric', { exact: true }).click();
    await section.getByText(/Screenshots 10 points.*Cite two sources/s).waitFor();
    await section.getByText('Presentation rubric', { exact: true }).click();
    await section.getByText('Structure and citations: 25 points.', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Due date', { exact: true }).inputValue(), '2028-03-01');
    assert.equal(await page.getByPlaceholder('Pages 40 to 52, odd problems only').inputValue(), instructions);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const beforeReview = await stored();
    const assignmentUrl = page.url();
    await section.getByText('Instructor rubric', { exact: true }).locator('..').getByRole('link', { name: 'Check a draft' }).click();
    await page.getByRole('heading', { name: 'Check a draft against a rubric', exact: true }).waitFor();
    assert.equal(await page.getByLabel('Saved rubric', { exact: true }).locator('option:checked').textContent(), 'Instructor rubric');
    const privateDraft = 'This is my draft, not part of the assignment record.';
    await page.getByLabel('Paste your draft').fill(privateDraft);
    await page.getByRole('button', { name: 'Check draft', exact: true }).click();
    await page.getByRole('heading', { name: 'What to review' }).waitFor();
    await page.getByText('2 rubric lines reviewed.', { exact: false }).waitFor();
    await page.getByRole('checkbox', { name: 'Mark rubric line 1 reviewed' }).check();
    await page.getByText('You reviewed 1 of 2.', { exact: false }).waitFor();
    await page.getByRole('combobox', { name: 'Saved rubric' }).selectOption({ label: 'Presentation rubric' });
    assert.equal(await page.getByRole('heading', { name: 'What to review' }).count(), 0);
    await page.getByRole('button', { name: 'Check draft', exact: true }).click();
    await page.getByText('1 rubric line reviewed.', { exact: false }).waitFor();
    assert.deepEqual(await stored(), beforeReview);
    assert.ok(!page.url().includes('draft,'), 'Pasted draft is never written into the URL');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.reload();
    assert.equal(await page.getByLabel('Paste your draft').inputValue(), '');
    assert.equal(await page.getByRole('heading', { name: 'What to review' }).count(), 0);
    await page.goto(assignmentUrl);
    await section.getByText('Instructor rubric', { exact: true }).click();
    const originalLink = section.getByRole('link', { name: 'Open original PDF', exact: true });
    assert.ok((await originalLink.getAttribute('href')).endsWith('/files/' + initial.files[0].id));
    await originalLink.click();
    await page.getByRole('heading', { name: 'Instructor rubric.pdf', exact: true }).waitFor();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Download', exact: true }).click();
    const download = await downloadPromise;
    assert.deepEqual(await readFile(await download.path()), pdf, 'The original, not a reconstructed PDF, is downloadable');
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    if (server.pid) try { process.kill(-server.pid, 'SIGTERM'); } catch { /* already closed */ }
  }
});

test('draft review preserves every original line, finds literal requirements, and does not infer grades', async () => {
  const { checkRubricDraft, rubricPointRange } = await import('../src/data/rubricDraftReview.ts');
  const text = '5 | At least 10 words\r\n\r\n5 | Use heading "Results"\r\n10 | Explain statistical evidence';
  const hits = checkRubricDraft(text, 'Results\nStatistical evidence appears here.');
  assert.deepEqual(hits.map(row => [row.line, row.original, row.state]), [
    [1,'5 | At least 10 words','revise'], [3,'5 | Use heading "Results"','found'], [4,'10 | Explain statistical evidence','manual'],
  ]);
  assert.match(hits[2].evidence, /Possible related excerpt/);
  assert.equal(rubricPointRange(hits,{1:'8'}),null);
  assert.deepEqual(rubricPointRange(hits,{1:'2.25',3:'3'}),{low:5.25,high:15.25,total:20,scored:2});
  assert.equal(rubricPointRange(checkRubricDraft('Focus on reasoning', 'Reasoning'), {}), null);
  assert.throws(() => checkRubricDraft(text,'x'.repeat(100001)),/no text was cut/);
  const rows = Array.from({length:1000},(_,i) => 'Rubric line ' + i).join('\n');
  assert.equal(checkRubricDraft(rows, 'Draft').at(-1).original, 'Rubric line 999');
});

test('Writing Helper cites exact draft text and leaves sourced figures and clear text alone', async () => {
  const { reviewDraftWriting } = await import('../src/data/draftWritingHelper.ts');
  const sample = 'This shows an improvement. Research shows 42% of people prefer it.\n\nThe trial recorded 70% participation (Lee, 2024).';
  const report = reviewDraftWriting(sample);
  assert.equal(report.paragraphs, 2);
  assert.deepEqual(report.tips.map(tip => [tip.kind, tip.paragraph, sample.slice(tip.start, tip.end)]), [
    ['clarity', 1, 'This shows an improvement.'],
    ['support', 1, 'Research shows 42% of people prefer it.'],
  ]);
  assert.deepEqual(reviewDraftWriting('The team reviewed three options.').tips, []);
  const big = 'word '.repeat(200) + ' end.';
  assert.ok(reviewDraftWriting(big).tips.some(tip => tip.kind === 'structure'));
  assert.throws(() => reviewDraftWriting('x'.repeat(100_001)), /100,000/);
});

test('Writing Helper is opt-in, works without rubrics, and discards review output when text changes', async () => {
  const outDir = process.env.SF_RUBRIC_TEST_DIST || 'dist';
  const server = spawn('npx', ['vite','preview','--outDir',outDir,'--port','4289','--strictPort'], { stdio:'ignore', detached:true });
  let browser;
  try {
    for (let attempt = 0; attempt < 100; attempt++) {
      try { if ((await fetch(base)).ok) break; } catch {}
      await new Promise(resolve => setTimeout(resolve,100));
    }
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 320, height: 720 }, serviceWorkers: 'block' });
    await returningStudent(context);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const requests = [];
    page.on('request', request => { if (request.method() !== 'GET') requests.push(request.url()); });
    await page.goto(base + '#/planner');
    await page.getByRole('link', { name: 'Review a draft', exact: true }).click();
    const button = page.getByRole('button', { name: 'Get writing suggestions' });
    const output = page.getByTestId('writing-helper-results');
    await button.waitFor();
    assert.ok(await button.isDisabled());
    const editor = page.getByLabel('Paste your draft');
    const draft = 'This shows a difference. Research shows 42% of people prefer it.';
    await editor.fill(draft);
    assert.equal(await output.count(), 0);
    assert.ok(await page.getByRole('button', { name: 'Check draft', exact: true }).isDisabled());
    await button.click();
    await output.getByText('2 places to review.', { exact: false }).waitFor();
    await output.getByRole('combobox', { name: 'Show suggestions' }).selectOption('support');
    assert.equal(await output.locator('q').textContent(), 'Research shows 42% of people prefer it.');
    assert.equal(await editor.inputValue(), draft);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const repeated = 'This sentence explains how the complete process works in practice.';
    const long = [repeated, ...Array.from({length:30}, (_, i) => 'The observation for row ' + i + ' appears on page ' + (i+1) + '.'), repeated, 'We could of checked the source last week.'].join('\n\n');
    await editor.fill(long);
    await button.click();
    await output.getByRole('combobox', { name: 'Show suggestions' }).selectOption('grammar');
    await output.getByRole('button', { name: 'Show in pasted draft', exact: true }).click();
    const selected = () => editor.evaluate(el => ({ value: el.value.slice(el.selectionStart, el.selectionEnd), at: el.selectionStart, scroll: el.scrollTop }));
    const grammar = await selected();
    assert.equal(grammar.value, 'could of');
    assert.ok(grammar.scroll > 0, 'jump scrolls inside the draft to the later paragraph');
    await output.getByRole('combobox', { name: 'Show suggestions' }).selectOption('repetition');
    const duplicate = output.locator('li').filter({hasText:'This sentence repeats earlier wording'}).first();
    await duplicate.getByRole('button', { name: 'Show earlier passage', exact: true }).click();
    assert.deepEqual(await selected(), {value: repeated, at: 0, scroll: 0});
    assert.deepEqual(requests, []);
    await editor.fill('The team considered several options.');
    await output.waitFor({state:'detached'});
    await button.click();
    await output.getByText('No suggestions from these checks.', { exact: false }).waitFor();
    await page.reload();
    assert.equal(await editor.inputValue(), '');
    assert.equal(await output.count(), 0);
  } finally {
    await browser?.close();
    if (server.pid) try { process.kill(-server.pid, 'SIGTERM'); } catch {}
  }
});


test('Writing Helper makes common punctuation and grammar suggestions, separates flow from repetition, and preserves qualifying differences', async () => {
  const { reviewDraftWriting } = await import('../src/data/draftWritingHelper.ts');
  const repeated = 'The final report explains how the entire process worked during review.';
  const contrast = 'The final report does not explain how the entire process worked during review.';
  const similar = 'The final report explains how the entire process worked during our review.';
  const sample = [
    'The result , however, is a preliminary finding. We could of checked it earlier.',
    'The witness said “She are ready” in the recorded conversation.',
    'The first test included a separate control sample. The first result showed a broad range. The first response was to rerun the trial.',
    repeated, contrast, similar, repeated,
  ].join('\n\n');
  const { tips } = reviewDraftWriting(sample);
  assert.ok(tips.some(tip => tip.kind === 'punctuation' && tip.example));
  assert.ok(tips.some(tip => tip.kind === 'grammar' && sample.slice(tip.start, tip.end) === 'could of'));
  assert.ok(!tips.some(tip => tip.kind === 'grammar' && sample.slice(tip.start, tip.end) === 'She are'));
  assert.ok(tips.some(tip => tip.kind === 'flow' && /openings/.test(tip.title)));
  const repetitions = tips.filter(tip => tip.kind === 'repetition');
  assert.ok(repetitions.some(tip => sample.slice(tip.start, tip.end) === repeated));
  assert.ok(repetitions.some(tip => sample.slice(tip.start, tip.end) === similar && /overlap/.test(tip.title)));
  assert.ok(!repetitions.some(tip => sample.slice(tip.start, tip.end) === contrast));
  assert.ok(repetitions.every(tip => tip.compare.start < tip.start));
});
