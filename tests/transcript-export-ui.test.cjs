const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const returningStudent = require('./returningStudent.cjs');

test('the recording page downloads a full transcript and prints only its own contents', async () => {
  const port = 4797;
  const base = `http://localhost:${port}/`;
  const server = spawn('npx', ['vite', 'preview', '--outDir', process.env.SF_TRANSCRIPT_TEST_DIST || 'dist-account', '--port', String(port), '--strictPort'], { cwd: path.join(__dirname, '..'), stdio: 'ignore', detached: true });
  let browser;
  try {
    for (let i = 0; i < 80; i++) {
      try { if ((await fetch(base)).ok) break; } catch { /* await preview */ }
      await new Promise(resolve => setTimeout(resolve, 125));
    }
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true, serviceWorkers: 'block' });
    await returningStudent(context);
    await context.addInitScript(() => {
      delete window.showSaveFilePicker;
      window.print = () => {
        const printout = document.querySelector('.transcript-print');
        window.printedTranscript = { text: printout.textContent, printVisible: getComputedStyle(printout).display !== 'none', appHidden: getComputedStyle(document.getElementById('root')).display === 'none' };
        window.dispatchEvent(new Event('afterprint'));
      };
    });
    const page = await context.newPage();
    await page.goto(base + '#/library');
    const wav = Buffer.alloc(1644);
    wav.write('RIFF', 0); wav.writeUInt32LE(1636, 4); wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(1600, 40);
    await page.getByTestId('file-input').first().setInputFiles({ name: 'Lecture.wav', mimeType: 'audio/wav', buffer: wav });
    await page.getByRole('link', { name: 'Lecture.wav', exact: true }).first().click();
    await page.evaluate(() => { window.__testTranscript = 'A test lecture. Final sentence for export.'; });
    await page.getByTestId('make-transcript').click();
    const panel = page.getByTestId('transcript-panel');
    const format = panel.getByLabel('Export format');
    for (const [type, extension] of [['txt','txt'],['docx','docx'],['md','md'], ['vtt','vtt']]) {
      await format.selectOption(type);
      const [download] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Download transcript', exact: true }).click()]);
      assert.equal(download.suggestedFilename(), 'Lecture - Transcript.' + extension);
      const payload = await fs.readFile(await download.path());
      assert.ok(payload.length > 12);
      if (type !== 'docx') assert.match(payload.toString(), /Final sentence for export/);
    }
    await format.selectOption('pdf');
    await page.emulateMedia({ media: 'print' });
    await panel.getByRole('button', { name: 'Print / Save as PDF' }).evaluate(button => button.click());
    const printed = await page.evaluate(() => window.printedTranscript);
    assert.match(printed.text, /Final sentence for export/);
    assert.equal(printed.printVisible, true);
    assert.equal(printed.appHidden, true);
    await page.emulateMedia({ media: 'screen' });
    assert.equal(await page.locator('.transcript-print').count(), 0);
    assert.equal(await page.getByTestId('audio-player').isVisible(), true);
  } finally {
    await browser?.close();
    try { process.kill(-server.pid); } catch { /* stopped */ }
  }
});
