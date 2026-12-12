const assert = require('node:assert/strict');
const { test } = require('node:test');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

test('a student can attach a transcript without a speech model and turn it into notes', async (t) => {
  const port = process.env.SF_PASTED_TRANSCRIPT_PORT || '4692';
  const base = 'http://localhost:' + port + '/';
  const server = spawn('npx', ['--no-install', 'vite', 'preview', '--port', port, '--strictPort', ...(process.env.SF_PASTED_TRANSCRIPT_DIST ? ['--outDir', process.env.SF_PASTED_TRANSCRIPT_DIST] : [])], { stdio: 'ignore', detached: true });
  t.after(() => { try { process.kill(-server.pid, 'SIGTERM'); } catch {} });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(base)).ok) break; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 320, height: 760 }, serviceWorkers: 'block' });
  await returningStudent(context);
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  await page.goto(base + '#/library');
  const wav = Buffer.alloc(1644);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  await page.getByTestId('file-input').setInputFiles({ name: 'Biology lecture.wav', mimeType: 'audio/wav', buffer: wav });
  await page.getByRole('link', { name: 'Biology lecture.wav', exact: true }).click();
  await page.getByText('Paste a transcript you already have', { exact: true }).click();
  const save = page.getByRole('button', { name: 'Save pasted transcript', exact: true });
  assert.equal(await save.isDisabled(), true);
  const phrase = 'An estuary is a coastal body of water where fresh and salt water mix.';
  await page.getByLabel('Transcript text', { exact: true }).fill(phrase);
  await save.click();
  const transcript = page.getByTestId('transcript-text');
  await transcript.getByText(phrase, { exact: true }).waitFor();
  assert.equal(await transcript.getByRole('option', { name: /Captions/ }).count(), 0);
  assert.equal(await transcript.getByRole('button', { name: 'Make it again' }).count(), 0);
  await page.reload();
  await transcript.getByText(phrase, { exact: true }).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await transcript.getByRole('link', { name: 'Draft notes from transcript', exact: true }).click();
  await page.getByRole('heading', { name: 'Draft lecture notes from transcript', exact: true }).waitFor();
  await page.getByTestId('outline-import').locator('.bulk-preview').getByText(phrase, { exact: true }).first().waitFor();
});
