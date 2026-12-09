const { revealCourseForm } = require('./workspace-navigation.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const port = 4571;
const url = `http://localhost:${port}/`;
function slidesPdf() {
  const chunks = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 160 160] /Resources << >> /Contents 5 0 R >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 160 160] /Resources << >> /Contents 5 0 R >>',
    '<< /Length 0 >>\nstream\nendstream',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = chunks.map((obj, index) => {
    const at = pdf.length;
    pdf += `${index + 1} 0 obj\n${obj}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${chunks.length + 1}\n0000000000 65535 f \n`
    + offsets.map(at => String(at).padStart(10, '0') + ' 00000 n \n').join('')
    + `trailer\n<< /Size ${chunks.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

test('a recorded class preserves two explicit PDF marks and follows a backward seek', { timeout: 45000 }, async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'lecture-slide-'));
  let browser;
  const args = ['vite', 'preview', '--port', String(port), '--strictPort'];
  if (process.env.STUDY_FORGE_PREVIEW_DIR) args.push('--outDir', process.env.STUDY_FORGE_PREVIEW_DIR);
  const server = spawn('npx', args, { cwd: path.join(__dirname, '..'), stdio: 'ignore', detached: true });
  try {
    for (let attempt = 0; attempt < 80; attempt++) {
      try { if ((await fetch(url)).ok) break; } catch { /* starting */ }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    browser = await chromium.launchPersistentContext(path.join(work, 'profile'), {
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
      viewport: { width: 390, height: 844 }, serviceWorkers: 'block',
    });
    await returningStudent(browser);
    const page = browser.pages()[0] ?? await browser.newPage();
    page.setDefaultTimeout(10000);
    await page.goto(url + '#/courses');
    await revealCourseForm(page);
    await page.getByLabel('Course name').fill('Cell Science');
    await page.getByRole('button', { name: 'Create course' }).click();
    await page.getByRole('heading', { name: 'Cell Science', exact: true }).waitFor();
    await page.getByTestId('file-input').first().setInputFiles({ name: 'Cell slides.pdf', mimeType: 'application/pdf', buffer: slidesPdf() });
    await page.getByRole('link', { name: 'Cell slides.pdf', exact: true }).waitFor();
    await page.getByRole('link', { name: 'Record a lecture for this course' }).click();
    await page.getByLabel('Recording name').fill('Biology lecture with slides');
    await page.getByRole('button', { name: 'Start recording', exact: true }).click();
    const capture = page.getByTestId('lecture-slide-capture');
    await capture.getByLabel('Lecture slide deck').selectOption({ label: 'Cell slides.pdf' });
    await capture.getByText('Page 1 of 2', { exact: true }).waitFor();
    await capture.getByRole('button', { name: 'Show inline preview' }).click();
    await capture.locator('canvas[data-page="1"]').waitFor();
    await capture.getByRole('button', { name: 'Mark page 1 now' }).click();
    await capture.getByText('Page 1 pinned to the recording.').waitFor();
    await capture.getByRole('button', { name: 'Next page', exact: true }).click();
    await capture.getByRole('button', { name: 'Previous page', exact: true }).click();
    await capture.getByRole('button', { name: 'Next page', exact: true }).click();
    await capture.locator('canvas[data-page="2"]').waitFor();
    // Give both markers a distinguishable persisted position, independent of download timing.
    await page.waitForTimeout(1100);
    await capture.getByRole('button', { name: 'Mark page 2 now' }).click();
    await capture.getByText('Page 2 pinned to the recording.').waitFor();
    // The selected point needs recorded audio after it, not an end-of-file race.
    await page.waitForTimeout(900);
    await page.getByRole('button', { name: 'Stop and save' }).click();
    await page.getByText(/Saved .Biology lecture with slides/).waitFor();
    await page.getByRole('link', { name: /^(?:Open it with your notes|Play it)$/ }).click();
    const timeline = page.getByTestId('lecture-slide-review');
    await timeline.getByRole('button', { name: /Cell slides\.pdf · Page 2/ }).waitFor();
    assert.equal(await timeline.getByRole('listitem').count(), 2);
    await page.waitForFunction(() => Number.isFinite(document.querySelector('[data-testid=audio-player]')?.duration));
    await timeline.getByRole('button', { name: /Cell slides\.pdf · Page 2/ }).click();
    await timeline.getByTestId('current-lecture-slide').getByText(/Page 2/).waitFor();
    await timeline.getByRole('button', { name: 'Show synced slide preview' }).click();
    await timeline.locator('canvas[data-page="2"]').waitFor();
    await timeline.getByRole('button', { name: /Cell slides\.pdf · Page 1/ }).click();
    await page.getByTestId('audio-player').evaluate(audio => audio.pause());
    await timeline.getByTestId('current-lecture-slide').getByText(/Page 1/).waitFor();
    await timeline.locator('canvas[data-page="1"]').waitFor();
    await page.reload();
    await timeline.getByRole('button', { name: /Cell slides\.pdf · Page 2/ }).waitFor();
    assert.equal(await timeline.getByRole('listitem').count(), 2);
    await timeline.getByRole('link', { name: 'Open Cell slides.pdf · Page 2' }).click();
    await page.getByRole('group', { name: 'PDF controls' }).getByText('Page 2 of 2').waitFor();
  } finally {
    await browser?.close().catch(() => undefined);
    try { if (server.pid) process.kill(-server.pid); } catch { /* already stopped */ }
    fs.rmSync(work, { recursive: true, force: true });
  }
});
