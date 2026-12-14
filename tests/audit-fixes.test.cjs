// Fixes from the signed-in audit on Dec 12, 2026, checked so they stay fixed.
const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const port = Number(process.env.AUDIT_FIXES_PORT || 4612);
const base = `http://localhost:${port}/`;
let server, browser;

before(async () => {
  server = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { stdio: 'ignore', detached: true });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(base)).ok) break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  if (server?.pid) try { process.kill(-server.pid); } catch {}
});

/** A student with one course in use, one in Trash, a deadline this week, and a titled note. */
async function student(t, viewport, mobile = false) {
  const context = await browser.newContext({ viewport, hasTouch: mobile, isMobile: mobile, serviceWorkers: 'block' });
  t.after(() => context.close());
  await returningStudent(context);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(base + '#/courses');
  await page.getByRole('heading', { name: 'Courses', exact: true }).waitFor();
  await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('study-forge');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const now = Date.now();
      const soon = new Date(now + 3 * 86400000);
      const due = [soon.getFullYear(), soon.getMonth() + 1, soon.getDate()].map(part => String(part).padStart(2, '0')).join('-');
      const tx = db.transaction(['courses', 'plannerItems', 'notes'], 'readwrite');
      tx.onerror = () => reject(tx.error);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.objectStore('courses').put({ id: 'marine', name: 'Marine Science', color: '#176b72', code: '', term: '', position: 0, status: 'active', statusAt: now, createdAt: now, updatedAt: now });
      tx.objectStore('courses').put({ id: 'old', name: 'ACC 211', color: '#176b72', code: '', term: '', position: 1, status: 'trashed', statusAt: now, createdAt: now, updatedAt: now });
      tx.objectStore('plannerItems').put({ id: 'essay', title: 'Compare two tidal habitats', courseId: 'marine', estimateHours: null, materialIds: [], type: 'Assignment', dueDate: due, dueTime: '', status: 'Not Started', priority: 'Normal', points: null, earnedPoints: null, categoryId: null, details: '', createdAt: now, updatedAt: now });
      tx.objectStore('notes').put({ id: 'tides', title: 'Tidal habitats notes', body: 'Estuary: A coastal area where river water mixes with ocean water.', courseId: 'marine', topicId: null, materialId: null, createdAt: now, updatedAt: now });
    };
  }));
  return page;
}

test('a deadline title gets the room it needs in a half-width card on a computer', async (t) => {
  const page = await student(t, { width: 1280, height: 800 });
  await page.goto(base + '#/');
  const title = page.getByTestId('daily-home').getByRole('link', { name: 'Compare two tidal habitats', exact: true }).first();
  await title.waitFor();
  const box = await title.boundingBox();
  assert.ok(box.width >= 150, `the title is ${Math.round(box.width)}px wide, not squeezed into a sliver`);
});

test('courses in Trash are not offered in course pickers or counted as in use by Backup', async (t) => {
  const page = await student(t, { width: 1280, height: 800 });
  for (const route of ['planner', 'calendar']) {
    await page.goto(base + '#/' + route);
    const picker = page.getByRole('combobox', { name: 'Course', exact: true }).first();
    await picker.waitFor();
    const options = await picker.locator('option').allInnerTexts();
    assert.ok(options.includes('Marine Science'), `${route} offers the course in use`);
    assert.ok(!options.includes('ACC 211'), `${route} leaves out the course in Trash`);
  }
  await page.goto(base + '#/settings/storage?go=backup');
  await page.getByTestId('backup-summary').filter({ hasText: '1 course (plus 1 in Trash)' }).waitFor();
});

test('a reopened note shows its writing box above the bottom bar on a phone', async (t) => {
  for (const [width, height] of [[375, 812], [390, 844]]) {
    const page = await student(t, { width, height }, true);
    await page.goto(base + '#/notes/tides');
    const box = page.locator('textarea.note-body');
    await box.waitFor();
    const visible = await page.evaluate(() => {
      const top = document.querySelector('textarea.note-body').getBoundingClientRect().top;
      const bar = document.querySelector('nav[aria-label=Main]')?.getBoundingClientRect().top ?? innerHeight;
      return bar - top;
    });
    assert.ok(visible >= 120, `${Math.round(visible)}px of the writing box shows at ${width}px`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  }
});

test('Settings does not say reminders are missing right under Reminders', async (t) => {
  const page = await student(t, { width: 1280, height: 800 });
  await page.goto(base + '#/settings/all');
  await page.getByRole('heading', { name: 'Reminders and notifications' }).first().waitFor();
  assert.equal(await page.getByText(/once they exist/).count(), 0);
});
