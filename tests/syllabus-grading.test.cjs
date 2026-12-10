const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');
const { revealCourseForm } = require('./workspace-navigation.cjs');

const port = 4912, url = `http://localhost:${port}/`;
let server, browser;
before(async () => {
  server = spawn('npx', ['--no-install','vite','preview','--port',String(port),'--strictPort'], { stdio:'ignore', detached:true });
  for(let i=0;i<100;i++) { try { if((await fetch(url)).ok) break; } catch {} await new Promise(r=>setTimeout(r,100)); }
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); try { if(server?.pid) process.kill(-server.pid,'SIGTERM'); } catch {} });

test('syllabus grading matches explicit weights, not thresholds, points, penalties or conflicting rows', async () => {
  const { suggestSyllabusGradeWeights } = await import('../src/data/syllabusGrading.ts');
  const found = suggestSyllabusGradeWeights([
    'Grading breakdown','Homework: 30%', '20% — Quizzes', 'Final exam | 50%', 'Total 100%',
    'Grade thresholds','A: 90%','B: 80%', 'Reading Journal 100 points','Late homework 10%', 'Ineligible text 25%',
  ].join('\n'));
  assert.deepEqual(found.rows.map(({name,weight})=>[name,weight]), [['Homework',30],['Quizzes',20],['Final exam',50]]);
  assert.equal(found.conflict,false);
  const conflict = suggestSyllabusGradeWeights('Grading\nProject 25%\nPROJECT 35%\nEssays 20%');
  assert.deepEqual(conflict.rows.map(x=>x.name),['Essays']);
  assert.equal(conflict.conflict,true);
});

test('mobile syllabus grading preview saves reviewed weights without changing existing categories', async t => {
  const context = await browser.newContext({viewport:{width:320,height:800}, serviceWorkers:'block'});
  t.after(() => context.close());
  await returningStudent(context);
  const page=await context.newPage();
  await page.goto(url + '#/courses');
  await revealCourseForm(page);
  await page.getByLabel('Course name').fill('Introduction to Synthetic Design');
  await page.getByRole('button',{name:'Create course'}).click();
  await page.getByRole('heading',{name:'Introduction to Synthetic Design',level:1}).waitFor();
  const courseUrl=page.url();
  const grades=page.getByTestId('grades');
  await grades.getByLabel('Category',{exact:true}).fill('Homework');
  await grades.getByLabel('Weight %').fill('25');
  await grades.getByRole('button',{name:'Add category'}).click();
  await grades.getByRole('row',{name:/Homework/}).waitFor();
  await page.getByRole('link',{name:'Assignments and exams for this course'}).click();
  const panel=page.getByTestId('syllabus-import');
  await panel.getByText('Upload Syllabus',{exact:true}).click();
  await panel.getByLabel('Syllabus file').setInputFiles({
    name:'synthetic-weights.txt', mimeType:'text/plain',
    buffer:Buffer.from('Grading breakdown\nHomework: 30%\nQuizzes: 25%\nFinal exam: 50%\nTotal 105%'),
  });
  const preview=panel.getByTestId('syllabus-grading-review');
  await preview.getByText(/Already in this course/).waitFor();
  await preview.getByText(/Total after adding: 100%/).waitFor();
  const final = preview.getByRole('group',{name:'Grading category 3'});
  await final.getByLabel('Weight (%)').fill('51');
  assert.equal(await preview.getByRole('button',{name:'Save grading categories'}).isEnabled(), false);
  await final.getByLabel('Weight (%)').fill('50');
  const categories=async()=>page.evaluate(async()=>{const db=await new Promise((ok,fail)=>{const r=indexedDB.open('study-forge');r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);});
    return new Promise((ok,fail)=>{const r=db.transaction('gradeCategories').objectStore('gradeCategories').getAll();r.onsuccess=()=>{ok(r.result.map(c=>[c.name,c.weight]).sort());db.close();};r.onerror=()=>fail(r.error);});});
  assert.deepEqual(await categories(),[['Homework',25]]);
  await preview.getByRole('button',{name:'Save grading categories'}).click();
  await preview.getByText('Added 2 grading categories. Existing grades and categories were not changed.').waitFor();
  assert.deepEqual(await categories(),[['Final exam',50],['Homework',25],['Quizzes',25]]);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth===innerWidth),true);
  await page.goto(courseUrl);
  const heading=page.getByRole('heading',{name:'Introduction to Synthetic Design',level:1});
  await heading.waitFor();
  assert.equal(await heading.evaluate(el=>getComputedStyle(el).boxShadow),'none');
  await grades.getByRole('row',{name:/Final exam/}).waitFor();
});
