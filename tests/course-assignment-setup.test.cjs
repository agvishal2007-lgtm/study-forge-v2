const { revealCourseForm } = require('./workspace-navigation.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');
const base = 'http://localhost:4294/';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOlhAekAAAAASUVORK5CYII=', 'base64');

test('course assignment keeps a working Doc link, instructions screenshot, and original rubric together', async () => {
  const server = spawn('npx', ['vite', 'preview', '--port', '4294', '--strictPort', ...(process.env.SF_RUBRIC_TEST_DIST ? ['--outDir', process.env.SF_RUBRIC_TEST_DIST] : [])], { stdio: 'ignore', detached: true });
  let browser;
  try {
    for (let i = 0; i < 100; i++) {
      try { if ((await fetch(base)).ok) break; } catch { /* starting */ }
      await new Promise(resolve => setTimeout(resolve,100));
    }
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await returningStudent(context);
    await context.addInitScript(() => { delete window.showSaveFilePicker; });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '#/courses');
    await revealCourseForm(page);
    await page.getByLabel('Course name').fill('Research class');
    await page.getByRole('button', {name:'Create course'}).click();
    if ((await page.getByRole('heading',{name:'Research class',exact:true}).count()) === 0) {
      const course = page.getByRole('link',{name:'Research class',exact:true});
      if (await course.isVisible()) await course.click();
    }
    await page.getByRole('heading',{name:'Research class',exact:true}).waitFor();
    const courseUrl = page.url();
    const assignments = page.getByRole('region', { name:'Assignments',exact:true });
    await assignments.getByRole('link',{name:'Add assignment',exact:true}).click();
    await page.getByRole('heading',{name:'Add assignment',exact:true}).waitFor();
    const title = page.getByLabel('Name',{exact:true});
    await title.click();
    await title.pressSequentially('Research summary');
    assert.equal(await title.inputValue(), 'Research summary');
    await page.getByLabel('Due date',{exact:true}).fill('2028-03-12');
    await page.getByPlaceholder('Pages 40 to 52, odd problems only').fill('Original directions.');
    const url = 'https://docs.google.com/document/u/1/d/Assignment_DOC123/edit?usp=sharing#heading=h.origin';
    const clean = 'https://docs.google.com/document/d/Assignment_DOC123/edit';
    await page.getByLabel('Google work link (optional)').fill(url);
    assert.equal(await title.inputValue(), 'Research summary');
    await page.getByRole('button',{name:'Save item',exact:true}).click();
    // Wait for the saved assignment route, then for its attachment area to mount.
    // CI can have several browser processes still using the runner at this point.
    try {
      await page.waitForURL(url => /#\/planner\/(?!new(?:[?]|$))[^?]+$/.test(url.hash), { timeout: 10_000 });
    } catch (error) {
      const screen = await page.locator('h1, [role="alert"]').allTextContents();
      throw new Error(`Assignment didn't open after save: ${page.url()}; ${screen.join('; ')}; page errors: ${errors.join('; ')}`, {cause: error});
    }
    await page.getByRole('heading', { name: 'Assignment saved', exact:true }).waitFor({ timeout: 20_000 });

    await page.getByRole('status').filter({ hasText: 'Assignment saved.' }).waitFor();

    const directions = page.getByTestId('assignment-directions-files');
    await directions.waitFor({ timeout: 20_000 });
    await directions.getByTestId('assignment-directions-picker').setInputFiles({name:'Assignment instructions.png',mimeType:'image/png',buffer:png});
    await directions.getByRole('button',{name:'Attach selected files'}).click();
    await directions.getByText('1 file attached.',{exact:false}).waitFor();

    const rubrics = page.getByTestId('assignment-rubrics');
    const fixture = await context.newPage();
    await fixture.setContent('<p>Reasoning: connect evidence to the claim. 12 points.</p>');
    const pdf = await fixture.pdf();
    await fixture.close();
    await rubrics.getByLabel('Choose a rubric file').setInputFiles({name:'Official scoring guide.pdf',mimeType:'application/pdf',buffer:pdf});
    await rubrics.getByRole('button',{name:'Use extracted rubric text'}).click();
    await rubrics.getByRole('button',{name:'Save rubric',exact:true}).click();
    await rubrics.getByText('Rubric saved to this assignment.').waitFor();
    await page.reload();
    assert.equal(await page.getByRole('link',{name:'Open linked Google Doc'}).getAttribute('href'),clean);
    assert.equal(await page.getByLabel('Due date',{exact:true}).inputValue(),'2028-03-12');
    assert.equal(await page.getByPlaceholder('Pages 40 to 52, odd problems only').inputValue(),'Original directions.');
    const linked = page.getByTestId('linked-files');
    await linked.getByRole('link',{name:'Assignment instructions.png',exact:true}).waitFor();
    await linked.getByRole('link',{name:'Official scoring guide.pdf',exact:true}).waitFor();
    await rubrics.getByText('Official scoring guide',{exact:true}).click();
    await rubrics.getByText(/connect evidence to the claim/).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const assignmentUrl = page.url();
    await page.goto(courseUrl);
    await assignments.getByRole('link',{name:'Research summary',exact:true}).waitFor();

    await page.goto(base + '#/settings/all');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button',{name:'Create backup'}).click()]);
    const backupFile = await download.path();
    const restoredContext = await browser.newContext({serviceWorkers:'block'});
    await returningStudent(restoredContext);
    const restored = await restoredContext.newPage();
    restored.setDefaultTimeout(8000);
    await restored.goto(base + '#/settings/all');
    await restored.getByTestId('restore-input').setInputFiles({name:'study-forge-backup.zip',mimeType:'application/zip',buffer:require('node:fs').readFileSync(backupFile)});
    await restored.getByRole('dialog').getByRole('button',{name:'Restore',exact:true}).click();
    await restored.getByTestId('restore-report').waitFor();
    await restored.goto(assignmentUrl);
    assert.equal(await restored.getByRole('link',{name:'Open linked Google Doc'}).getAttribute('href'),clean);
    const restoredLinks = restored.getByTestId('linked-files');
    await restoredLinks.getByRole('link',{name:'Assignment instructions.png',exact:true}).waitFor();
    await restoredLinks.getByRole('link',{name:'Official scoring guide.pdf',exact:true}).waitFor();
    const restoredRubrics = restored.getByTestId('assignment-rubrics');
    await restoredRubrics.getByText('Official scoring guide',{exact:true}).click();
    assert.equal(await restoredRubrics.getByRole('link',{name:'Open original PDF'}).getAttribute('href'),
      await restoredLinks.getByRole('link',{name:'Official scoring guide.pdf',exact:true}).getAttribute('href'));
    await restoredContext.close();
    assert.deepEqual(errors,[]);
  } finally {
    await browser?.close();
    if (server.pid) process.kill(-server.pid,'SIGTERM');
  }
});
