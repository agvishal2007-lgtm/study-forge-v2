const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const root = path.join(__dirname, '..');
const port = 4327;
const origin = `http://localhost:${port}/`;

test('course recording shortcut fills its next title without starting, permits editing, and files audio with its notes', { timeout: 60_000 }, async () => {
  const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(port), '--strictPort', '--outDir', process.env.STUDYFORGE_RECORDING_DIST || 'dist'], { cwd: root, stdio: 'ignore' });
  let browser;
  try {
    for (let tries = 0; ; tries++) {
      try { if ((await fetch(origin)).ok) break; } catch { /* starting */ }
      assert.ok(tries < 60, 'preview server did not start');
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    browser = await chromium.launch({
      executablePath: process.env.STUDYFORGE_TEST_CHROMIUM || undefined,
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await returningStudent(context);
    await context.addInitScript(() => {
      window.mediaRequests = 0;
      const post = MessagePort.prototype.postMessage;
      MessagePort.prototype.postMessage = function (...args) {
        if (window.slowScreen) setTimeout(() => post.apply(this, args), 400);
        else post.apply(this, args);
      };
      if (!navigator.mediaDevices) return;
      const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = (...args) => {
        window.mediaRequests++;
        return original(...args);
      };
    });
    const page = await context.newPage();
    await page.goto(origin);
    await page.getByRole('heading').first().waitFor();
    await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('study-forge');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const tx = db.transaction(['courses', 'topics', 'materials'], 'readwrite');
      const courses = tx.objectStore('courses');
      [
        { id: 'bio', name: 'Biology', code: 'BIO 101' },
        { id: 'art', name: 'Studio Art', code: '' },
      ].forEach(course => courses.put({ ...course, color: '#123456', createdAt: 1, status: 'active', statusAt: 1 }));
      tx.objectStore('topics').put({ id: 'cells', courseId: 'bio', name: 'Cells', position: 0, status: 'active', statusAt: 1, createdAt: 1, updatedAt: 1 });
      [
        { id: 'a', courseId: 'bio', name: 'BIO 101 · Lecture 1.webm', mimeType: 'audio/webm' },
        { id: 'b', courseId: 'bio', name: 'Old Biology name · Lecture 3.mp4', mimeType: 'video/mp4', status: 'archived' },
        { id: 'c', courseId: 'art', name: 'Lecture 8.m4a', mimeType: 'audio/mp4' },
        { id: 'handout', courseId: 'bio', name: 'BIO 101 · Lecture 50.pdf', mimeType: 'application/pdf' },
      ].forEach(media => tx.objectStore('materials').put({ kind: 'upload', hash: media.id, size: 1, url: '', category: 'other', topicId: null, status: 'active', statusAt: 1, createdAt: 1, ...media }));
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    });
    await page.goto(`${origin}#/courses/bio`);
    await page.getByRole('link', { name: /record (?:a )?lecture/i }).click();
    const name = page.getByLabel('Recording name');
    const course = page.getByLabel('Course', { exact: true });
    const topic = page.getByLabel('Topic', { exact: true });
    const waitForTitle = (title) => page.waitForFunction(value => [...document.querySelectorAll('input')].some(input => input.value === value), title);
    await waitForTitle('BIO 101 · Lecture 4');
    assert.equal(await name.inputValue(), 'BIO 101 · Lecture 4');
    assert.equal(await course.inputValue(), 'bio');
    await topic.selectOption('cells');
    await course.selectOption('art');
    await waitForTitle('Studio Art · Lecture 9');
    assert.equal(await topic.inputValue(), '');
    await name.fill('Lab art critique');
    await course.selectOption('bio');
    assert.equal(await name.inputValue(), 'Lab art critique');
    await topic.selectOption('cells');
    assert.equal(await page.evaluate(() => window.mediaRequests), 0, 'the shortcut did not ask for the microphone');
    await name.fill('BIO 101 · Lecture 12');
    await page.getByRole('button', { name: 'Start recording' }).click();
    const notes = page.getByTestId('lecture-notes');
    assert.equal(await notes.getByLabel('Title', { exact: true }).inputValue(), 'Lecture 12');
    assert.equal(await notes.getByTestId('save-status').textContent(), 'Saves as you type');
    await notes.getByLabel('Your note').fill('Example of a course-filed lecture note.');
    // Stop only once some sound is really stored. (waitForFunction would not wait for a promise.)
    const stored = () => page.evaluate(() => new Promise(resolve => {
      const request = indexedDB.open('study-forge');
      request.onsuccess = () => {
        const count = request.result.transaction('recordingChunks').objectStore('recordingChunks').count();
        count.onsuccess = () => { request.result.close(); resolve(count.result); };
      };
    }));
    for (let tries = 0; !(await stored()); tries++) {
      assert.ok(tries < 100, 'a piece of the recording was stored');
      await page.waitForTimeout(150);
    }
    // The last words are typed right before Stop, on a device slow to update its screen.
    await notes.getByLabel('Your note').fill('Example of a course-filed lecture note. Last words.');
    await page.evaluate(() => { window.slowScreen = true; });
    await page.getByRole('button', { name: 'Stop and save' }).click();
    await page.getByRole('link', { name: 'Open it with your notes' }).waitFor();
    assert.equal(await page.evaluate(() => window.mediaRequests), 1);
    const result = await page.evaluate(async () => {
      const db = await new Promise(resolve => {
        const request = indexedDB.open('study-forge');
        request.onsuccess = () => resolve(request.result);
      });
      const tx = db.transaction(['materials', 'notes']);
      const all = name => new Promise(resolve => {
        const request = tx.objectStore(name).getAll();
        request.onsuccess = () => resolve(request.result);
      });
      const [media, notes] = await Promise.all([all('materials'), all('notes')]);
      const file = media.find(item => item.name.startsWith('BIO 101 · Lecture 12.'));
      const note = notes.find(item => item.materialId === file?.id);
      db.close();
      return [file?.courseId, file?.topicId, note?.body, note?.title, notes.length];
    });
    assert.deepEqual(result, ['bio', 'cells', 'Example of a course-filed lecture note. Last words.', 'Lecture 12', 1]);
  } finally {
    await browser?.close();
    server.kill();
  }
});
