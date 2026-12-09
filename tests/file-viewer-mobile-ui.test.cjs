const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const port = Number(process.env.FILE_VIEWER_PORT || 4594);
const root = `http://localhost:${port}/`;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-file-viewer-mobile-'));
let server, browser, page;
const errors = [];
before(async () => {
  const out = process.env.STUDY_FORGE_PREVIEW_DIR;
  const args = ['vite', 'preview', '--port', String(port), '--strictPort', ...(out ? ['--outDir', out] : [])];
  server = spawn('npx', args, { cwd: path.join(__dirname, '..'), stdio: 'ignore', detached: true });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(root)).ok) break; } catch { /* starting */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  browser = await chromium.launchPersistentContext(path.join(work, 'profile'), {
    viewport: { width: 320, height: 690 }, isMobile: true, hasTouch: true, serviceWorkers: 'block',
  });
  await returningStudent(browser);
  page = browser.pages()[0] ?? await browser.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
});

after(async () => {
  await browser?.close();
  try { if (server) process.kill(-server.pid); } catch { /* exited */ }
  fs.rmSync(work, { recursive: true, force: true });
  assert.deepEqual(errors, []);
});

function pdf(withText = false) {
  const pageText = 'BT /F1 14 Tf 50 720 Td (Water vapor cools and condenses.) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents 5 0 R >>',
    withText ? '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 6 0 R >> >> /Contents 7 0 R >>'
      : '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents 5 0 R >>',
    '<< /Length 0 >>\nstream\nendstream',
    ...(withText ? ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${pageText.length} >>\nstream\n${pageText}\nendstream`] : []),
  ];
  let document = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => { const at = document.length; document += `${i + 1} 0 obj\n${object}\nendobj\n`; return at; });
  const at = document.length;
  document += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('')}`;
  return Buffer.from(document + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`);
}

function wav() {
  const size = 4 * 8000 * 2;
  const buffer = Buffer.alloc(44 + size);
  buffer.write('RIFF', 0); buffer.writeUInt32LE(36 + size, 4); buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(8000, 24); buffer.writeUInt32LE(16000, 28);
  buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36); buffer.writeUInt32LE(size, 40);
  return buffer;
}

async function upload(name, mimeType, buffer) {
  await page.goto(root + '#/library');
  await page.getByTestId('file-input').setInputFiles({ name, mimeType, buffer });
  await page.getByRole('link', { name, exact: true }).click();
  await page.getByRole('heading', { name, exact: true }).waitFor();
}

async function fitsPage() {
  const sizes = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  assert.ok(sizes[0] <= sizes[1], `page overflows at ${sizes}`);
}

test('a phone PDF opens on readable content, with usable controls, notes, and original download', { timeout: 35000 }, async () => {
  const name = 'CourseNotesWithAnEspeciallyLongFilenameThatShouldWrapWithoutHidingTheReader.pdf';
  await upload(name, 'application/pdf', pdf());
  const canvas = page.getByTestId('pdf-canvas');
  await page.locator('canvas[data-rendered-page="1"]').waitFor();
  const controls = page.getByRole('group', { name: 'PDF controls' });
  const box = await canvas.boundingBox();
  assert.ok(box.width <= 320 && box.width > 200 && box.y < 480, JSON.stringify(box));
  assert.ok((await page.getByTestId('book-tools').boundingBox()).y > box.y);
  assert.ok((await page.getByRole('region', { name: 'Manage file' }).boundingBox()).y > box.y);
  for (const button of await controls.getByRole('button').all()) assert.ok((await button.boundingBox()).height >= 44);
  await controls.getByRole('button', { name: 'Next page' }).click();
  await page.locator('canvas[data-rendered-page="2"]').waitFor();
  await controls.getByRole('button', { name: 'Zoom in' }).click();
  await controls.getByText('125%').waitFor();
  await fitsPage();
  await page.getByRole('button', { name: 'Note this page' }).click();
  const notes = page.getByRole('complementary', { name: 'Notes beside this file' });
  await notes.waitFor();
  assert.equal(await canvas.isVisible(), false);
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'File' }).click();
  await page.locator('canvas[data-rendered-page="2"]').waitFor();
  assert.equal(await controls.getByText('125%').isVisible(), true);
  await controls.getByRole('button', { name: 'Previous page' }).click();
  await page.locator('canvas[data-rendered-page="1"]').waitFor();
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Notes' }).click();
  await notes.getByRole('button', { name: 'Go to page 2' }).click();
  await page.locator('canvas[data-rendered-page="2"]').waitFor();
  await page.evaluate(() => { HTMLElement.prototype.requestFullscreen = undefined; });
  await page.getByRole('button', { name: 'Full screen', exact: true }).click();
  const exit = page.getByRole('button', { name: 'Exit full screen' });
  await exit.click();
  assert.equal(await page.getByRole('button', { name: 'Full screen', exact: true }).evaluate(el => el === document.activeElement), true);
  const [saved] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download', exact: true }).click()]);
  assert.equal(saved.suggestedFilename(), name);
  assert.deepEqual(fs.readFileSync(await saved.path()), pdf());
  await page.getByRole('region', { name: 'Manage file' }).getByRole('button', { name: 'Pin', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'Unpin', exact: true }).getAttribute('aria-pressed'), 'true');
  await page.locator('.undo-bar').getByRole('button', { name: 'Dismiss' }).click();
});

test('mobile recordings start with a playable audio player; notes and format export remain reachable', { timeout: 25000 }, async () => {
  await upload('Class recording.wav', 'audio/wav', wav());
  const player = page.getByTestId('audio-player');
  await player.waitFor();
  assert.ok((await player.boundingBox()).y < 360);
  await player.evaluate(audio => audio.play());
  await page.waitForFunction(() => document.querySelector('audio[data-testid="audio-player"]')?.currentTime > 0.05);
  await player.evaluate(audio => { audio.pause(); audio.currentTime = 1.4; });
  await page.getByRole('region', { name: 'Manage file' }).getByRole('button', { name: 'Pin', exact: true }).click();
  await page.getByRole('button', { name: 'Unpin', exact: true }).waitFor();
  assert.ok(await player.evaluate(audio => audio.currentTime >= 1.3), 'a library update does not restart the recording');
  await page.locator('.undo-bar').getByRole('button', { name: 'Dismiss' }).click();
  assert.ok((await page.getByTestId('recording-export').boundingBox()).y > (await player.boundingBox()).y);
  await page.getByTestId('recording-export').getByText('More export options').click();
  await page.getByTestId('recording-export').getByRole('button', { name: /^Original/ }).waitFor();
  await fitsPage();
});

test('saved addresses keep open-original before secondary actions at phone width', { timeout: 25000 }, async () => {
  await page.goto(root + '#/library');
  const form = page.getByTestId('save-link');
  const adder = page.locator('details.link-adder');
  if (!(await adder.evaluate(el => el.open))) await adder.locator('summary').click();
  const url = 'https://example.com/' + 'unbroken'.repeat(30);
  await form.getByLabel('Web address').fill(url);
  await form.getByLabel('Name it (optional)').fill('Research original');
  await form.getByRole('button', { name: 'Save link' }).click();
  await page.getByRole('link', { name: 'Research original', exact: true }).click();
  const open = page.getByRole('link', { name: 'Open in a new tab' });
  assert.equal(await open.getAttribute('href'), url);
  assert.equal(await open.getAttribute('rel'), 'noopener noreferrer');
  const manage = page.getByRole('region', { name: 'Manage saved link' });
  assert.ok((await open.boundingBox()).y < (await manage.boundingBox()).y);
  await manage.getByLabel('Kind').selectOption('research');
  await page.getByText(/Research · example.com/).waitFor();
  await fitsPage();
});

test('Study Reader searches a saved source, shows checked context without a model, and opens the cited copy', { timeout: 35000 }, async () => {
  const text = 'First, the chloroplast captures light energy. Later, that light energy helps make sugars.';
  await page.evaluate(() => { Object.defineProperty(window, 'LanguageModel', { value: undefined, configurable: true }); });
  await upload('Plant study.txt', 'text/plain', Buffer.from(text));
  await page.getByRole('button', { name: 'Open passage tools' }).click();
  const input = page.getByLabel('Words from this source');
  await input.fill('captures LIGHT  energy');
  await page.getByRole('button', { name: 'Find passage', exact: true }).click();
  await page.locator('.passage-match mark').getByText('captures light energy').waitFor();
  await page.getByRole('button', { name: 'Explain this passage' }).click();
  await page.getByText('No generated explanation is available.', { exact: false }).waitFor();
  await fitsPage();
  await page.getByRole('link', { name: 'Open original passage' }).click();
  const cited = page.getByTestId('cited-source');
  await cited.locator('mark').getByText('captures light energy').waitFor();
  assert.ok(!page.url().includes('captures'), 'Private quote not copied into URL');
});

test('Study Reader uses a text selection taken inside the displayed file', { timeout: 35000 }, async () => {
  const text = 'Erosion carries sediment into the river.';
  await upload('River study.txt', 'text/plain', Buffer.from(text));
  await page.locator('.text-view').evaluate(el => {
    const range = document.createRange();
    range.setStart(el.firstChild, 0);
    range.setEnd(el.firstChild, 14);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page.getByRole('button', { name: 'Open passage tools' }).click();
  await page.locator('.passage-match mark').getByText('Erosion carrie', { exact: true }).waitFor();
  await fitsPage();
});

test('a PDF passage links to its verified physical page', { timeout: 35000 }, async () => {
  await upload('Water cycle.pdf', 'application/pdf', pdf(true));
  await page.getByRole('button', { name: 'Open passage tools' }).click();
  await page.getByLabel('Words from this source').fill('vapor cools and condenses');
  await page.getByRole('button', { name: 'Find passage', exact: true }).click();
  await page.getByRole('link', { name: 'Open original passage' }).click();
  await page.getByRole('link', { name: 'View PDF page 2' }).waitFor();
  await page.locator('canvas[data-rendered-page="2"]').waitFor();
});
