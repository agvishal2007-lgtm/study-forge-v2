const { mainTab, tools, openTool, revealCourseForm } = require('./workspace-navigation.cjs');
// Notes tests, in a real browser.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const URL_BASE = 'http://localhost:4176/';
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-notes-'));
const shots = path.join(__dirname, '..', 'test-output');
fs.mkdirSync(shots, { recursive: true });
const pdf = path.join(work, 'chapter.txt');
fs.writeFileSync(pdf, 'Chapter one text\n');
let server;
let context;
let page;
const pageErrors = [];

// On a phone, sections that aren't on the bottom bar are under More.
const nav = (name) => openTool(page, name);
const status = () => page.getByTestId('save-status');
const newNote = async () => {
  await page.getByRole('button', { name: /New note/ }).first().click();
  await page.locator('textarea.note-body').waitFor();
};

before(async () => {
  server = spawn('npx', ['vite', 'preview', '--port', '4176', '--strictPort'], { cwd: path.join(__dirname, '..'), stdio: 'ignore', detached: true });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(URL_BASE)).ok) break; } catch { /* still starting */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  context = await chromium.launchPersistentContext(path.join(work, 'p'), { viewport: { width: 1280, height: 800 } });
  await returningStudent(context);
  page = context.pages()[0] ?? (await context.newPage());
  page.on('pageerror', (error) => pageErrors.push(`${error.message}${error.stack ? `\n${error.stack}` : ''}`));
  await page.goto(URL_BASE);
});

after(async () => {
  await context?.close().catch(() => undefined);
  if (server) process.kill(-server.pid);
  fs.rmSync(work, { recursive: true, force: true });
});

test('a blank note leaves nothing behind', async () => {
  await nav('Notes');
  await newNote();
  await page.waitForTimeout(800);
  await nav('Notes');
  await page.getByText('No notes yet').waitFor();
});

test('a note saves itself and survives closing the browser', async () => {
  await newNote();
  await page.getByLabel('Title').fill('Accounting equation');
  await page.locator('textarea.note-body').fill('Assets = Liabilities + Equity\nLine two');
  await status().getByText('Saved').waitFor();
  await page.screenshot({ path: path.join(shots, 'note-editor.png') });
  await context.close();
  context = await chromium.launchPersistentContext(path.join(work, 'p'), { viewport: { width: 1280, height: 800 } });
  await returningStudent(context);
  page = context.pages()[0] ?? (await context.newPage());
  page.on('pageerror', (error) => pageErrors.push(`${error.message}${error.stack ? `\n${error.stack}` : ''}`));
  await page.goto(URL_BASE);
  await page.getByRole('link', { name: 'Accounting equation' }).click();
  assert.equal(await page.locator('textarea.note-body').inputValue(), 'Assets = Liabilities + Equity\nLine two');
});

test('leaving right after typing still saves', async () => {
  await page.locator('textarea.note-body').fill('Typed then left at once');
  await nav('Library');
  await page.getByRole('heading', { name: 'Library' }).waitFor();
  await nav('Notes');
  await page.getByRole('link', { name: 'Accounting equation' }).click();
  await page.waitForFunction(() => document.querySelector('textarea')?.value === 'Typed then left at once');
});

test('reloading right after typing still saves', async () => {
  await page.locator('textarea.note-body').fill('Assets = Liabilities + Equity');
  await status().getByText('Saved').waitFor();
  await page.locator('textarea.note-body').fill('Typed then reloaded');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await status().getByText('Saved').waitFor();
  await page.reload();
  await page.waitForFunction(() => document.querySelector('textarea')?.value === 'Typed then reloaded');
});

test('notes can be searched by their contents', async () => {
  await nav('Notes');
  await newNote();
  await page.locator('textarea.note-body').fill('Mitochondria are the powerhouse');
  await status().getByText('Saved').waitFor();
  await nav('Notes');
  await page.getByLabel('Search your notes').fill('POWERHOUSE');
  await page.getByRole('link', { name: 'Mitochondria are the powerhouse' }).waitFor();
  assert.equal(await page.locator('.files li').count(), 1);
  await page.getByLabel('Search your notes').fill('nothing like this');
  await page.getByText('No notes match that search').waitFor();
});

test('notes file under a course, a topic, and a file', async () => {
  await nav('Courses');
  await revealCourseForm(page);
  await page.getByLabel('Course name').fill('Biology');
  await page.getByRole('button', { name: 'Create course' }).click();
  await page.getByRole('heading', { name: 'Biology' }).waitFor();
  await page.getByLabel('New topic').fill('Cells');
  await page.getByRole('button', { name: 'Add topic' }).click();
  await page.getByRole('heading', { name: 'Cells' }).waitFor();

  await page.getByRole('button', { name: 'New note', exact: true }).click();
  await page.getByLabel('Title').fill('Course note');
  await status().getByText('Saved').waitFor();
  await page.goBack();
  await page.locator('section', { has: page.getByRole('heading', { name: 'Notes' }) }).getByRole('link', { name: 'Course note' }).waitFor();

  await page.getByRole('button', { name: 'New note for this topic' }).click();
  await page.getByLabel('Title').fill('Topic note');
  await status().getByText('Saved').waitFor();
  assert.notEqual(await page.getByLabel('Topic').inputValue(), '');
  await page.goBack();
  await page.locator('.topic').getByRole('link', { name: 'Topic note' }).waitFor();

  await page.getByTestId('file-input').first().setInputFiles(pdf);
  await page.locator('.save-panel').getByText('Saved', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Clear finished' }).click();
  await page.getByRole('link', { name: 'chapter.txt' }).click();
  await page.getByRole('heading', { name: 'Notes on this file' }).waitFor();
  await page.locator('.file-notes').getByRole('button', { name: 'New note' }).click();
  await page.getByLabel('Title').fill('Note about the file');
  await status().getByText('Saved').waitFor();
  await page.getByRole('link', { name: 'chapter.txt' }).click();
  await page.locator('.file-notes').getByRole('link', { name: 'Note about the file' }).waitFor();
  await page.screenshot({ path: path.join(shots, 'file-with-note.png') });
});

test('moving a note to another course sticks', async () => {
  await nav('Notes');
  await page.getByRole('link', { name: 'Accounting equation' }).click();
  await page.getByLabel('Course').selectOption({ label: 'Biology' });
  await status().getByText('Saved').waitFor();
  await page.reload();
  await page.waitForFunction(() => document.querySelector('select option:checked')?.textContent === 'Biology');
});

test('edits in two tabs never silently overwrite each other', async () => {
  const url = page.url();
  const other = await context.newPage();
  await other.goto(url);
  await other.locator('textarea.note-body').fill('From the other tab');
  await other.getByTestId('save-status').getByText('Saved').waitFor();

  await page.locator('textarea.note-body').fill('From this tab');
  await page.getByTestId('note-conflict').waitFor();
  await page.screenshot({ path: path.join(shots, 'note-conflict.png') });
  assert.equal(await page.locator('textarea.note-body').inputValue(), 'From this tab', 'text stays on screen');

  await page.getByRole('button', { name: 'Use the other version' }).click();
  assert.equal(await page.locator('textarea.note-body').inputValue(), 'From the other tab');

  await other.reload();
  await other.locator('textarea.note-body').fill('Other tab again');
  await other.getByTestId('save-status').getByText('Saved').waitFor();
  await page.locator('textarea.note-body').fill('This tab wins');
  await page.getByTestId('note-conflict').waitFor();
  await page.getByRole('button', { name: "Keep what's on this screen" }).click();
  await status().getByText('Saved').waitFor();
  await other.reload();
  await other.waitForFunction(() => document.querySelector('textarea')?.value === 'This tab wins');

  // Walking away from a conflict keeps both versions.
  await other.locator('textarea.note-body').fill('Other tab final');
  await other.getByTestId('save-status').getByText('Saved').waitFor();
  await page.locator('textarea.note-body').fill('Walked away version');
  await page.getByTestId('note-conflict').waitFor();
  await nav('Notes');
  await page.getByRole('link', { name: /\(copy\)/ }).click();
  await page.waitForFunction(() => document.querySelector('textarea')?.value === 'Walked away version');
  await other.close();
});

test('a failed save says so, keeps the text, and can be retried', async () => {
  await nav('Notes');
  await page.getByRole('link', { name: /Mitochondria/ }).click();
  await page.evaluate(() => {
    window.__put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = () => { throw new DOMException('disk trouble', 'UnknownError'); };
  });
  await page.locator('textarea.note-body').fill('Do not lose me');
  await page.getByText("This note isn't saved").waitFor();
  assert.equal(await page.locator('textarea.note-body').inputValue(), 'Do not lose me');
  await page.evaluate(() => { IDBObjectStore.prototype.put = window.__put; });
  await page.getByRole('button', { name: 'Try saving again' }).click();
  await status().getByText('Saved').waitFor();
  await page.reload();
  await page.waitForFunction(() => document.querySelector('textarea')?.value === 'Do not lose me');
});

test('deleting asks first, and deleting a course or file keeps its notes', async () => {
  await page.getByRole('button', { name: 'Delete note' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  assert.equal(await page.locator('textarea.note-body').inputValue(), 'Do not lose me');
  await page.getByRole('button', { name: 'Delete note' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete note' }).click();
  await page.getByRole('heading', { name: 'Notes', exact: true }).waitFor();
  await page.getByRole('link', { name: 'Topic note' }).waitFor();
  assert.equal(await page.getByRole('link', { name: 'Do not lose me' }).count(), 0);

  await nav('Library');
  await page.getByRole('link', { name: 'chapter.txt' }).click();
  await page.getByRole('button', { name: 'Move to Trash' }).click();
  await page.getByRole('heading', { name: 'Biology' }).waitFor();
  await page.getByRole('button', { name: 'Move to Trash' }).click();
  await page.getByRole('heading', { name: 'Courses', exact: true }).waitFor();
  await nav('Notes');
  for (const name of ['Note about the file', 'Topic note', 'Course note']) await page.getByRole('link', { name }).waitFor();
  await page.getByRole('link', { name: 'Note about the file' }).click();
  await page.locator('textarea.note-body').waitFor();
  assert.equal(await page.getByLabel('Course').inputValue(), '');
});

test('phone layout keeps every destination with no sideways scrolling', async () => {
  await page.setViewportSize({ width: 360, height: 700 });
  for (const name of ['Today', 'Courses', 'Library', 'Study', 'Notes', 'Record', 'Settings']) {
    await nav(name);
    await page.waitForTimeout(100);
    const overflow = await page.evaluate(() => {
      const main = document.querySelector('main');
      const nav = document.querySelector('nav');
      return Math.max(document.documentElement.scrollWidth - innerWidth, main.scrollWidth - main.clientWidth, nav.scrollWidth - nav.clientWidth);
    });
    assert.ok(overflow <= 0, `${name} overflows by ${overflow}px`);
  }
  await page.screenshot({ path: path.join(shots, 'phone-settings-backup.png') });
  await nav('Notes');
  await page.getByRole('button', { name: 'New note' }).click();
  await page.locator('textarea.note-body').waitFor();
  await page.screenshot({ path: path.join(shots, 'phone-note.png') });
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('a note opened by accident can be cancelled, and Done saves and leaves', async () => {
  await page.goto(`${URL_BASE}#/notes`);
  await page.getByRole('button', { name: 'New note' }).waitFor();
  await page.waitForTimeout(500);
  const before = await page.locator('main a[href*="#/notes/"]').count();
  await page.getByRole('button', { name: 'New note' }).click();
  await page.getByTestId('note-cancel').click();
  await page.getByRole('heading', { name: 'Notes', exact: true }).waitFor();
  await page.waitForTimeout(500);
  assert.equal(await page.locator('main a[href*="#/notes/"]').count(), before, 'cancelling saved nothing');
  await page.getByRole('button', { name: 'New note' }).click();
  await page.getByLabel('Title').fill('Quick thought');
  assert.equal(await page.getByTestId('note-cancel').count(), 0, 'once something is typed, it offers Done instead');
  await page.getByTestId('note-done').click();
  await page.getByRole('heading', { name: 'Notes', exact: true }).waitFor();
  await page.locator('main').getByRole('link', { name: /Quick thought/ }).first().waitFor();
});

test('video links keep approved start times and reject credentials or unrelated domains', async () => {
  const { parseVideoSource, parseVideoTime, videoMomentUrl, readVideoNote, videoNoteBody, videoStudyText } = await import('../src/data/videoNotes.ts');
  const video = parseVideoSource('https://youtu.be/abcABC123_4?si=private-share-context&t=1h2m3s&autoplay=1');
  assert.deepEqual(video, { provider: 'YouTube', id: 'abcABC123_4', seconds: 3723 });
  assert.equal(videoMomentUrl(video), 'https://www.youtube.com/watch?v=abcABC123_4&t=3723s');
  assert.equal(videoMomentUrl(parseVideoSource('https://player.vimeo.com/video/81400335#t=1m2s')), 'https://vimeo.com/81400335#t=62s');
  for (const bad of [
    'javascript:alert(1)', 'http://youtu.be/abcABC123_4', 'https://youtube.com.attacker.invalid/watch?v=abcABC123_4',
    'https://site.invalid@youtube.com/watch?v=abcABC123_4', 'https://vimeo.com/81400335? h=private'.replace(' ', ''),
    'https://vimeo.com/81400335/privatetoken', 'https://youtu.be/abcABC123_4/other', 'https://youtu.be:8443/abcABC123_4',
  ]) assert.equal(parseVideoSource(bad), null, bad);
  assert.equal(parseVideoTime('1:02:03'), 3723);
  assert.equal(parseVideoTime('12:60'), null);
  assert.equal(parseVideoTime('24:00:00'), null);
  assert.equal(parseVideoTime('90'), 90);
  const body = videoNoteBody(video, 62, 'First note.') + '\nVideo moment 0:10: Earlier note.';
  assert.deepEqual(readVideoNote(body).moments.map(item => item.seconds), [10, 62]);
  assert.equal(videoStudyText(body), 'First note.\nEarlier note.');
});

test('save and reopen several moments from one video link on a phone without contacting the provider', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  const thirdPartyRequests = [];
  const listen = request => {
    if (/youtube\.com|youtu\.be|vimeo\.com/u.test(request.url())) thirdPartyRequests.push(request.url());
  };
  page.on('request', listen);
  try {
    await page.goto(`${URL_BASE}#/notes`);
    const form = page.getByTestId('new-video-lecture-note');
    await form.getByText('Take notes from a video link', { exact: true }).click();
    await form.getByLabel('Video link').fill('https://youtu.be/abcABC123_4?t=5m12s&si=omit-this');
    await form.getByLabel('Lecture title').fill('Eclipse lecture');
    await form.getByLabel('Note for this moment').fill('The Moon blocks sunlight during a solar eclipse.');
    await form.getByRole('button', { name: 'Save video note' }).click();
    const timeline = page.getByTestId('video-lecture-timeline');
    const initial = timeline.getByRole('link', { name: 'Open video at 5:12' });
    await initial.waitFor();
    assert.equal(await initial.getAttribute('href'), 'https://www.youtube.com/watch?v=abcABC123_4&t=312s');
    assert.equal(await initial.getAttribute('rel'), 'noopener noreferrer');
    await timeline.getByLabel('Timestamp for another moment').fill('0:60');
    await timeline.getByLabel('Note for another moment').fill('The umbra is the darkest part of a shadow.');
    await timeline.getByRole('button', { name: 'Add video moment' }).click();
    await timeline.getByRole('alert').getByText(/Enter a time/).waitFor();
    await timeline.getByLabel('Timestamp for another moment').fill('0:42');
    await timeline.getByRole('button', { name: 'Add video moment' }).click();
    await timeline.getByRole('link', { name: 'Open video at 0:42' }).waitFor();
    await page.getByTestId('save-status').getByText('Saved', { exact: true }).waitFor();
    await page.reload();
    await timeline.getByRole('link', { name: 'Open video at 0:42' }).waitFor();
    assert.deepEqual(await timeline.locator('ol a').allTextContents(), ['0:42', '5:12']);
    const [download] = await Promise.all([page.waitForEvent('download'), timeline.getByRole('button', { name: 'Download notes (.md)' }).click()]);
    const markdown = fs.readFileSync(await download.path(), 'utf8');
    assert.match(markdown, /# Eclipse lecture/);
    assert.match(markdown, /\[0:42\]\(https:\/\/www\.youtube\.com\/watch\?v=abcABC123_4&t=42s\)/);
    assert.doesNotMatch(markdown, /omit-this/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    await page.getByRole('link', { name: 'Use note outline', exact: true }).click();
    await page.getByText('Preview cards from this note', { exact: true }).click();
    const plain = await page.getByLabel('List of cards to import').inputValue();
    assert.match(plain, /blocks sunlight/);
    assert.match(plain, /darkest part/);
    assert.doesNotMatch(plain, /https:|Video moment|omit-this/u);
    assert.deepEqual(thirdPartyRequests, []);
  } finally {
    page.off('request', listen);
    await page.setViewportSize({ width: 1280, height: 800 });
  }
});

test('no uncaught errors happened during the whole run', () => {
  assert.deepEqual(pageErrors, []);
});

test('a stale note link offers recovery instead of opening a blank editor', async () => {
  await page.goto(URL_BASE + '#/notes');
  await newNote();
  await page.locator('textarea.note-body').fill('A note to recover from Trash');
  await status().getByText('Saved', { exact: true }).waitFor();
  await page.waitForFunction(() => !history.state?.usr?.newNote);
  const oldUrl = page.url();
  await page.getByRole('button', { name: 'Delete note', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete note', exact: true }).click();
  await page.getByRole('heading', { name: 'Notes', exact: true }).waitFor();
  await page.goto(oldUrl);
  await page.getByRole('heading', { name: 'Note not found', exact: true }).waitFor();
  assert.equal(await page.locator('textarea.note-body').count(), 0);
  await page.getByRole('link', { name: 'Check Trash', exact: true }).click();
  await page.getByText('A note to recover from Trash', { exact: true }).waitFor();
  assert.deepEqual(pageErrors, []);
});
