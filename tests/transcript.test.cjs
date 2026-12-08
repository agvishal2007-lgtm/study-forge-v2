// Making a transcript on the device (with the speech model stubbed), then finding it in search.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const PORT = 4198;
const URL_BASE = `http://localhost:${PORT}/`;
let server; let context; let page; let work;
const pageErrors = [];
// A timed transcript is read beside the notes at moments; the panel keeps its controls.
const transcriptWords = (pattern) => page.getByTestId('transcript-view').getByText(pattern).first();
// On a phone, sections that aren't on the bottom bar are under More.
const nav = async (name) => {
  const link = page.getByRole('navigation', { name: name === 'Settings' ? 'Account' : 'Main' }).getByRole('link', { name, exact: true });
  const more = page.getByRole('button', { name: 'More', exact: true });
  if (name !== 'Settings' && !(await link.first().isVisible()) && (await more.isVisible())) {
    if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click();
    return page.getByTestId('nav-more-sheet').getByRole('link', { name, exact: true }).click();
  }
  return link.first().click();
};

// A tiny, valid silent WAV so the browser treats it as real audio.
function silentWav(file) {
  const rate = 8000; const samples = rate / 10; const dataLen = samples * 2;
  const buf = Buffer.alloc(44 + dataLen);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + dataLen, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(dataLen, 40);
  fs.writeFileSync(file, buf);
}

async function addAudio() {
  await nav('Library');
  await page.getByTestId('file-input').setInputFiles(path.join(work, 'lecture.wav'));
  await page.getByRole('link', { name: 'lecture.wav', exact: true }).click();
  await page.getByRole('heading', { name: 'lecture.wav', exact: true }).waitFor();
}

before(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-transcript-'));
  silentWav(path.join(work, 'lecture.wav'));
  // Uses the test build, where the speech model is stubbed.
  server = spawn('npx', ['vite', 'preview', '--outDir', 'dist-account', '--port', String(PORT), '--strictPort'], { cwd: path.join(__dirname, '..'), stdio: 'ignore', detached: true });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(URL_BASE)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 250)); }
  context = await chromium.launchPersistentContext(path.join(work, 'profile'), { viewport: { width: 1280, height: 800 }, serviceWorkers: 'block', acceptDownloads: true });
  await returningStudent(context);
  await context.addInitScript('delete window.showSaveFilePicker;');
  page = context.pages()[0] ?? (await context.newPage());
  page.setDefaultTimeout(15000);
  page.on('pageerror', (error) => pageErrors.push(`${error.message}${error.stack ? `\n${error.stack}` : ''}`));
  await page.goto(URL_BASE);
  await page.getByLabel('Course name').waitFor();
});

after(async () => {
  await context?.close().catch(() => undefined);
  try { if (server) process.kill(-server.pid); } catch { /* stopped */ }
  fs.rmSync(work, { recursive: true, force: true });
});

test('a recording can be turned into a transcript, which is then searchable', async () => {
  await addAudio();
  const studyFromTranscript = page.getByRole('link', { name: 'Make study materials from transcript', exact: true });
  assert.equal(await studyFromTranscript.count(), 0, 'audio cannot be used as study text without a transcript');
  const materialId = new URL(page.url()).hash.split('/').at(-1);
  await page.evaluate(() => { window.__testTranscript = 'Today we covered how photosynthesis happens in the chloroplast.'; });
  await page.getByTestId('make-transcript').click();
  await page.getByTestId('transcript-text').waitFor();
  await transcriptWords(/photosynthesis happens in the chloroplast/).waitFor();
  // It survives a reload (it was saved).
  await page.reload();
  await page.getByTestId('transcript-text').waitFor();
  await transcriptWords(/chloroplast/).waitFor();
  assert.equal(await studyFromTranscript.getAttribute('href'), '#/cards/import?reading=1&material=' + materialId + '&transcript=1');
  await page.goto(`${URL_BASE}#/search`);
  await page.getByLabel('Search everything').fill('chloroplast');
  const hit = page.getByTestId('search-Files').getByRole('link', { name: 'lecture.wav' });
  await hit.first().waitFor();
  await page.getByText('Transcript').first().waitFor();
});

test('a transcript problem is shown and nothing is saved', async () => {
  await page.goto(`${URL_BASE}#/library`);
  await page.getByRole('link', { name: 'lecture.wav', exact: true }).click();
  await page.getByTestId('transcript-text').waitFor();
  // Remove the existing one first.
  await page.getByRole('button', { name: 'Delete transcript' }).click();
  await page.getByRole('button', { name: 'Delete transcript' }).nth(1).click();
  await page.getByTestId('make-transcript').waitFor();
  await page.evaluate(() => { window.__testTranscript = 'ERROR:The recording could not be read.'; });
  await page.getByTestId('make-transcript').click();
  await page.getByTestId('transcript-problem').getByText('The recording could not be read.').waitFor();
  assert.equal(await page.getByTestId('transcript-text').count(), 0);
});

test('a transcript is kept in a backup and comes back on restore', async () => {
  await page.goto(`${URL_BASE}#/library`);
  await page.getByRole('link', { name: 'lecture.wav', exact: true }).click();
  await page.evaluate(() => { window.__testTranscript = 'Elasticity measures how demand responds to price.'; });
  await page.getByTestId('make-transcript').click();
  await page.getByTestId('transcript-text').waitFor();
  await transcriptWords(/Elasticity/).waitFor();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    (async () => { await page.goto(`${URL_BASE}#/settings`); await page.getByRole('button', { name: 'Create backup' }).click(); })(),
  ]);
  const backup = path.join(work, 'backup.zip');
  await download.saveAs(backup);
  const second = await chromium.launchPersistentContext(path.join(work, 'fresh'), { viewport: { width: 1280, height: 800 }, serviceWorkers: 'block', acceptDownloads: true });
  await returningStudent(second);
  await second.addInitScript('delete window.showSaveFilePicker;');
  const fresh = second.pages()[0] ?? (await second.newPage());
  await fresh.goto(`${URL_BASE}#/settings`);
  await fresh.getByTestId('restore-input').setInputFiles(backup);
  await fresh.getByRole('dialog').getByRole('button', { name: 'Restore' }).click();
  await fresh.getByTestId('restore-report').waitFor();
  await fresh.goto(`${URL_BASE}#/search`);
  await fresh.getByLabel('Search everything').fill('elasticity');
  await fresh.getByTestId('search-Files').getByText('Transcript').first().waitFor();
  await second.close();
});

test('a saved transcript yields a local, source-linked study recap and downloadable WAV', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${URL_BASE}#/library`);
  await page.getByRole('link', { name: 'lecture.wav', exact: true }).click();
  const recap = page.getByTestId('study-recap');
  await recap.getByRole('button', { name: 'Preview recap' }).click();
  await recap.getByRole('checkbox', { name: 'Elasticity measures how demand responds to price.' }).waitFor();
  await recap.getByText('Read the recap script', { exact: true }).click();
  await recap.getByText(/Say two ideas back in your own words/).waitFor();
  await recap.getByRole('checkbox', { name: 'Include a recall prompt' }).uncheck();
  assert.equal(await recap.getByText(/Say two ideas back in your own words/).count(), 0);
  const [script] = await Promise.all([page.waitForEvent('download'), recap.getByRole('link', { name: 'Download recap script (.txt)' }).click()]);
  assert.match(fs.readFileSync(await script.path(), 'utf8'), /Source in Study Forge: http:\/\/localhost:4198\/#\/files\//);
  await recap.getByText('Make an audio file for offline listening', { exact: true }).click();
  await recap.getByRole('button', { name: 'Make audio file' }).click();
  const playable = recap.getByLabel('Generated study audio');
  await playable.waitFor();
  await page.waitForFunction(() => document.querySelector('audio[aria-label="Generated study audio"]')?.duration > 0);
  const [audio] = await Promise.all([page.waitForEvent('download'), recap.getByRole('link', { name: 'Download audio (.wav)' }).click()]);
  const bytes = fs.readFileSync(await audio.path());
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.toString('ascii', 8, 12), 'WAVE');
  assert.match(bytes.toString('utf8'), /Source in Study Forge: http:\/\/localhost:4198\/#\/files\//);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('a Library reading drafts source excerpts only after Preview, without changing the file', async () => {
  const text = 'Forest shade makes some streams cooler. Cooler water can hold more dissolved oxygen.';
  await page.goto(`${URL_BASE}#/library`);
  await page.getByTestId('file-input').setInputFiles({ name:'stream-reading.txt', mimeType:'text/plain', buffer:Buffer.from(text) });
  await page.getByRole('link', { name:'stream-reading.txt', exact:true }).click();
  const recap = page.getByTestId('study-recap');
  await recap.getByRole('button', { name:'Preview recap' }).waitFor();
  assert.equal(await recap.getByRole('checkbox').count(), 0);
  await recap.getByRole('button', { name:'Preview recap' }).click();
  await recap.getByRole('checkbox', { name:'Cooler water can hold more dissolved oxygen.' }).waitFor();
  await recap.getByRole('checkbox', { name:'Forest shade makes some streams cooler.' }).uncheck();
  await recap.getByText('Read the recap script', { exact:true }).click();
  await recap.getByText(/Point 1. Cooler water can hold more dissolved oxygen/).waitFor();
  assert.equal(await recap.getByText(/Point 1. Forest shade/).count(), 0);
  await page.getByText(text, { exact:true }).waitFor();
});

test('a saved note also yields a recap and survives without modifications', async () => {
  await page.goto(`${URL_BASE}#/notes`);
  await page.getByRole('button', { name:/New note/ }).first().click();
  const text = 'Gravity pulls objects toward one another. Mass affects the strength of gravitational attraction.';
  await page.getByLabel('Title').fill('Physics walk');
  await page.locator('textarea.note-body').fill(text);
  await page.getByTestId('save-status').getByText('Saved').waitFor();
  const recap = page.getByTestId('study-recap');
  await recap.getByRole('button', { name:'Preview recap' }).click();
  await recap.getByRole('checkbox', { name:'Gravity pulls objects toward one another.' }).waitFor();
  await page.reload();
  assert.equal(await page.locator('textarea.note-body').inputValue(), text);
  await page.getByTestId('study-recap').getByRole('button', { name:'Preview recap' }).waitFor();
});

test('the optional study voice runtime is not in the offline install manifest', () => {
  const worker = fs.readFileSync(path.join(__dirname, '..', 'dist-account', 'sw.js'), 'utf8');
  assert.doesNotMatch(worker, /study-voice\//);
});

test('a saved transcript remains a study source without recording bytes on this device', async () => {
  await page.goto(`${URL_BASE}#/library`);
  await page.getByRole('link', { name: 'lecture.wav', exact: true }).click();
  const materialId = new URL(page.url()).hash.split('/').at(-1);
  await page.getByTestId('audio-player').waitFor();
  // Simulate synced metadata and transcript on a new device before the original bytes were pulled.
  await page.evaluate(async (id) => {
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle('materials');
    await folder.removeEntry(id);
  }, materialId);
  await page.reload();
  await page.getByText(/This file is no longer on this device/).waitFor();
  const study = page.getByRole('link', { name: 'Make study materials from transcript', exact: true });
  assert.equal(await study.getAttribute('href'), '#/cards/import?reading=1&material=' + materialId + '&transcript=1');
  assert.equal(await page.getByRole('button', { name: 'Make it again', exact: true }).count(), 0);
  await study.click();
  await page.getByLabel('What do you want to make?').selectOption('quiz');
  const importer = page.getByTestId('outline-import');
  await importer.locator('summary').click();
  await importer.getByText(/Answer: responds/).waitFor();
  await importer.getByRole('button', { name: 'Save practice quiz', exact: true }).click();
  await page.getByRole('heading', { name: 'lecture.wav · Practice quiz', exact: true }).waitFor();
  const original = page.getByRole('link', { name: 'Open source file', exact: true });
  assert.equal(await original.getAttribute('href'), '#/files/' + materialId);
  await original.click();
  await page.getByText(/This file is no longer on this device/).waitFor();
});

test('no uncaught errors happened during the whole run', () => {
  assert.deepEqual(pageErrors, []);
});
