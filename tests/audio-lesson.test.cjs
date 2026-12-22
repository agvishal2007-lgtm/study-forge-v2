// Run with a test account build so the downloadable WAV never downloads a real voice model.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const { chromium } = require('playwright');
const returningStudent = require('./returningStudent.cjs');

const port = process.env.STUDY_FORGE_LECTURE_PORT || '4289';
const url = 'http://localhost:' + port + '/';
const dist = process.env.STUDY_FORGE_LECTURE_DIST || 'dist-account';
const errors = [];
let server, browser, page;

before(async () => {
  server = spawn('npx', ['--no-install', 'vite', 'preview', '--outDir', dist, '--port', port, '--strictPort'], { stdio:'ignore', detached:true });
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(url)).ok) { ready = true; break; } } catch { /* starting */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(ready, true, 'preview server ready');
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', acceptDownloads: true });
  await returningStudent(context);
  await context.addInitScript(() => {
    window.speechActions = [];
    Object.defineProperty(window, 'LanguageModel', { configurable: true, value: undefined });
    class TestUtterance { constructor(text) { this.text = text; } }
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: TestUtterance });
    Object.defineProperty(window, 'speechSynthesis', { value: {
      getVoices: () => [{ localService: false, lang: 'en-US', default: true }, { localService: true, lang: 'en-US' }],
      cancel: () => { window.speechActions.push('cancel'); },
      speak: utterance => window.speechActions.push({ text: utterance.text, local: utterance.voice.localService }),
    } });
  });
  page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => errors.push(error.message));
});
after(async () => {
  await browser?.close();
  if (server?.pid) process.kill(-server.pid, 'SIGTERM');
  assert.deepEqual(errors, []);
});

test('a long reading gives a chapter preview, local playback and offline downloads without changing the file', async () => {
  const start = 'A watershed collects water for a connected set of streams and rivers.';
  const last = 'The final field report marked checkpoint Delta at the confluence.';
  const section = [
    'Rain on a slope can travel across the ground or percolate through soil.',
    'A hydrologist compares the measurements before and after surface water enters the stream.',
    'For example, two stream gauges can show different readings after an upstream storm.',
    'Vegetation, pavement, and soil affect how quickly that water can reach the channel.',
  ].join(' ');
  const materialText = [start, ...Array.from({ length: 13 }, () => section), last].join('\n\n');
  await page.goto(url + '#/library');
  await page.getByTestId('file-input').setInputFiles({ name:'watershed.txt', mimeType:'text/plain', buffer:Buffer.from(materialText) });
  await page.getByRole('link', { name:'watershed.txt', exact:true }).click();

  const lesson = page.getByTestId('study-audio-lecture');
  const recap = page.getByTestId('study-recap');
  await recap.getByRole('button', { name:'Preview recap' }).waitFor();
  await lesson.getByRole('button', { name:'Preview audio lesson' }).click();
  const choose = lesson.getByLabel('Choose a chapter');
  const chapter = lesson.getByTestId('audio-lesson-chapter');
  await chapter.waitFor();
  assert.ok(await choose.locator('option').count() > 1, 'the long reading is not reduced to a single recap');
  await chapter.getByText('Read the chapter script').click();
  await chapter.getByText(start, { exact:false }).waitFor();
  await chapter.getByRole('button', { name:'Play chapter' }).click();
  await chapter.getByRole('button', { name:'Pause chapter' }).click();
  await chapter.getByText(/Resume picks up/).waitFor();
  await chapter.getByRole('button', { name:'Resume chapter' }).click();
  const actions = await page.evaluate(() => window.speechActions);
  const spoken = actions.filter(action => typeof action === 'object');
  assert.equal(spoken.length, 2);
  assert.equal(spoken[0].text, spoken[1].text, 'pause/resume restarts at the current passage');
  assert.equal(spoken.every(part => part.local), true, 'playback does not use cloud voices');
  await lesson.getByRole('button', { name:'Next chapter' }).click();
  await chapter.getByRole('button', { name:'Play chapter' }).waitFor();
  assert.equal(await page.evaluate(() => window.speechActions.at(-1)), 'cancel', 'changing the chapter cancels prior playback');

  const [txt] = await Promise.all([page.waitForEvent('download'), lesson.getByRole('link', { name:/Download the whole lesson script/ }).click()]);
  const full = await fs.readFile(await txt.path(), 'utf8');
  assert.ok(full.includes(start));
  assert.ok(full.includes(last));
  assert.ok(full.includes(`Source in Study Forge: ${url}#/files/`));

  await chapter.getByText('Make a chapter audio file for offline listening').click();
  await chapter.getByRole('button', { name:'Make chapter audio file' }).click();
  const [wav] = await Promise.all([page.waitForEvent('download'), chapter.getByRole('link', { name:'Download chapter audio (.wav)' }).click()]);
  assert.match(wav.suggestedFilename(), /chapter-02\.wav$/);
  const bytes = await fs.readFile(await wav.path());
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.toString('ascii', 8, 12), 'WAVE');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.reload();
  await lesson.getByRole('button', { name:'Preview audio lesson' }).waitFor();
  await recap.getByRole('button', { name:'Preview recap' }).waitFor();
});

test('a saved recording transcript, even with no audio on this device, can become a lesson', async () => {
  // A small real silent WAV opens the audio viewer; the test backend supplies transcript text.
  const samples = 800;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(samples * 2, 40);
  await page.goto(url + '#/library');
  await page.getByTestId('file-input').setInputFiles({ name:'recording-for-audio-lesson.wav', mimeType:'audio/wav', buffer:wav });
  await page.getByRole('link', { name:'recording-for-audio-lesson.wav', exact:true }).click();
  const transcript = 'Condensation happens when water vapor cools. For example, droplets form outside a cold glass when warmer humid air touches it.';
  await page.evaluate(text => { window.__testTranscript = text; }, transcript);
  await page.getByTestId('make-transcript').click();
  await page.getByTestId('transcript-text').waitFor();
  const id = new URL(page.url()).hash.split('/').at(-1);
  await page.evaluate(async materialId => {
    const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('materials');
    await folder.removeEntry(materialId);
  }, id);
  await page.reload();
  await page.getByText(/This file is no longer on this device/).waitFor();
  const lesson = page.getByTestId('study-audio-lecture');
  await lesson.getByRole('button', { name:'Preview audio lesson' }).click();
  await lesson.getByText('Read the chapter script', { exact:true }).click();
  await lesson.getByText(/Condensation happens when water vapor cools/).waitFor();
  await lesson.getByText('Examples from the source (1)', { exact:true }).click();
  await lesson.getByText('For example, droplets form outside a cold glass when warmer humid air touches it.', { exact:true }).waitFor();
});

test('a saved note can become a lesson without adding a second note or overwriting its text', async () => {
  const title = 'Sound notes for the lecture';
  const body = 'Sound is a vibration that travels through a medium. The study chapter describes how the speed changes between materials.';
  await page.goto(url + '#/notes');
  await page.getByRole('button', { name:/New note/ }).first().click();
  await page.getByLabel('Title').fill(title);
  await page.locator('textarea.note-body').fill(body);
  await page.getByTestId('save-status').getByText('Saved').waitFor();
  const lesson = page.getByTestId('study-audio-lecture');
  await lesson.getByRole('button', { name:'Preview audio lesson' }).click();
  await lesson.getByText('Read the chapter script').click();
  await lesson.getByText(/Sound is a vibration that travels through a medium/).waitFor();
  await lesson.getByLabel('Listening format').selectOption('podcast');
  await lesson.getByText('Ask a question before making audio', { exact:true }).click();
  await lesson.getByRole('textbox', { name:'Your question' }).fill('What is sound?');
  await lesson.getByRole('button', { name:'Ask Study Forge' }).click();
  const noteLink = lesson.getByRole('link', { name:'Open highlighted passage (new tab)' });
  const [noteTab] = await Promise.all([page.waitForEvent('popup'), noteLink.click()]);
  await noteTab.getByTestId('cited-source').locator('mark').getByText('Sound is a vibration that travels through a medium.', { exact:true }).waitFor();
  await noteTab.close();
  await page.reload();
  assert.equal(await page.locator('textarea.note-body').inputValue(), body);
});

test('a PowerPoint lesson keeps slide text and speaker notes together', async () => {
  await page.goto(url + '#/library');
  await page.getByTestId('file-input').setInputFiles(require('node:path').join(__dirname, 'fixtures/matrix/lecture.pptx'));
  await page.getByRole('link', { name:'lecture.pptx', exact:true }).click();
  const lesson = page.getByTestId('study-audio-lecture');
  await lesson.getByRole('button', { name:'Preview audio lesson' }).click();
  await lesson.getByText('Read the chapter script', { exact:true }).click();
  const script = await lesson.getByTestId('audio-lesson-chapter').locator('.transcript-body').innerText();
  assert.match(script, /Photosynthesis[\s\S]*MATRIX-SLIDE light becomes sugar[\s\S]*speaker note/);
});

test('two-voice podcast pauses for a source question, resumes at that instant, and downloads its PCM WAV', async () => {
  const excerpt = 'Capillary action moves water through narrow spaces.';
  await page.goto(url + '#/library');
  await page.getByTestId('file-input').setInputFiles({
    name:'podcast-questions.txt', mimeType:'text/plain', buffer:Buffer.from('## Water\n' + excerpt + '\nA water drop beads on a waxy leaf.'),
  });
  await page.getByRole('link', { name:'podcast-questions.txt', exact:true }).click();
  const lesson = page.getByTestId('study-audio-lecture');
  await lesson.getByRole('button', { name:'Preview audio lesson' }).click();
  await lesson.getByLabel('Listening format').selectOption('podcast');
  await lesson.getByText('Make two-voice podcast audio for offline listening', { exact:true }).click();
  await lesson.getByRole('button', { name:'Make podcast audio file' }).click();
  const player = lesson.getByLabel('Generated study audio');
  await player.waitFor();
  await player.evaluate(audio => new Promise((resolve, reject) => {
    if (audio.readyState >= 1) { resolve(); return; }
    audio.addEventListener('loadedmetadata', resolve, { once:true });
    audio.addEventListener('error', reject, { once:true });
  }));
  await player.evaluate(audio => { audio.currentTime = .4; return audio.play(); });
  await lesson.getByRole('button', { name:'Pause and ask about the source' }).click();
  const question = lesson.getByRole('textbox', { name:'Your question' });
  await question.waitFor();
  assert.equal(await question.evaluate(input => input === document.activeElement), true);
  const interrupted = await player.evaluate(audio => ({ time: audio.currentTime, paused: audio.paused, src: audio.src }));
  assert.equal(interrupted.paused, true);
  assert.ok(interrupted.time >= .4);
  await question.fill('What is capillary action?');
  await question.press('Enter');
  await lesson.locator('blockquote').getByText(excerpt, { exact:true }).waitFor();
  await lesson.getByText('Chapter 1: Water', { exact:true }).waitFor();
  await lesson.getByText(/A written answer wasn’t available/).waitFor();
  await page.evaluate((quote) => {
    Object.defineProperty(window, 'LanguageModel', { configurable: true, value: {
      availability: async () => 'available',
      create: async () => ({
        prompt: async (request) => {
          const { question } = JSON.parse(request);
          return JSON.stringify({ lines: [{ citation: 1, answer: 'Water can move through narrow spaces.', quote:
            question.includes('Neptune') ? 'This made-up quote is absent.' : quote }] });
        },
        destroy() {},
      }),
    } });
  }, excerpt);
  await lesson.getByRole('button', { name:'Ask Study Forge' }).click();
  await lesson.getByText('Water can move through narrow spaces.', { exact:true }).waitFor();
  let searched = 0;
  await page.context().route('https://www.google.com/search?**', async route => {
    searched++;
    const parameters = new URL(route.request().url()).searchParams;
    assert.equal(parameters.get('q'), 'photosynthesis -site:wikipedia.org');
    assert.doesNotMatch(route.request().url(), /capillary|podcast-questions/i);
    await route.fulfill({ contentType:'text/html', body:'<h1>Public Google search test</h1>' });
  });
  await lesson.getByText('Search the web separately', { exact:true }).click();
  const web = lesson.getByRole('searchbox', { name:'Public search terms' });
  assert.equal(await web.inputValue(), '');
  assert.equal(searched, 0);
  await web.fill('photosynthesis');
  assert.equal(searched, 0);
  const google = lesson.getByRole('link', { name:'Search Google (new tab)' });
  const [googleTab] = await Promise.all([page.waitForEvent('popup'), google.click()]);
  await googleTab.getByRole('heading', { name:'Public Google search test' }).waitFor();
  await googleTab.close();
  assert.equal(searched, 1);
  await page.context().unroute('https://www.google.com/search?**');
  const sourceLink = lesson.getByRole('link', { name:'Open original source (new tab)' });
  assert.match(await sourceLink.getAttribute('href'), /#\/files\//);
  const [sourceTab] = await Promise.all([page.waitForEvent('popup'), sourceLink.click()]);
  await sourceTab.getByRole('heading', { name: 'podcast-questions.txt', exact: true }).waitFor();
  await sourceTab.close();
  const highlight = lesson.getByRole('link', { name:'Open highlighted passage (new tab)' }).first();
  const [highlightedTab] = await Promise.all([page.waitForEvent('popup'), highlight.click()]);
  await highlightedTab.getByTestId('cited-source').locator('mark').getByText(excerpt, { exact:true }).waitFor();
  await highlightedTab.close();
  assert.equal(await player.evaluate(audio => audio.currentTime), interrupted.time, 'checking the source preserves the paused position');
  await question.fill('What is capillary action on Neptune?');
  await lesson.getByRole('button', { name:'Ask Study Forge' }).click();
  await lesson.getByText(/No matching passage in this lesson/).waitFor();
  assert.equal(await player.evaluate(audio => audio.currentTime), interrupted.time, 'questions do not advance playback');
  await player.evaluate(audio => {
    // Capture the position synchronously at the actual resume call, not after the play clock advances.
    const play = audio.play.bind(audio);
    audio.play = () => { audio.dataset.resumeTime = String(audio.currentTime); return play(); };
  });
  await lesson.getByRole('button', { name:'Resume podcast' }).click();
  assert.equal(Number(await player.getAttribute('data-resume-time')), interrupted.time);
  assert.equal(await player.evaluate(audio => audio.src === audio.ownerDocument.querySelector('[download="study-forge-podcast-chapter-01.wav"]').href), true);
  assert.equal(await player.evaluate(audio => audio.src), interrupted.src);
  await lesson.getByRole('button', { name:'Pause and ask about the source' }).click();
  await lesson.getByRole('button', { name:'Close and stay paused' }).click();
  assert.equal(await player.evaluate(audio => audio.paused), true);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

  const [wav] = await Promise.all([page.waitForEvent('download'), lesson.getByRole('link', { name:'Download podcast audio (.wav)' }).click()]);
  assert.equal(wav.suggestedFilename(), 'study-forge-podcast-chapter-01.wav');
  const bytes = await fs.readFile(await wav.path());
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.toString('ascii', 8, 12), 'WAVE');
  assert.equal(bytes.readUInt16LE(20), 1, 'PCM format');
  assert.equal(bytes.readUInt16LE(22), 1, 'mono');
  assert.equal(bytes.readUInt16LE(34), 16, '16-bit samples');
  assert.match(bytes.toString('utf8'), /Source in Study Forge:.*#\/files\//);
  const rate = bytes.readUInt32LE(24);
  const sampleCount = bytes.readUInt32LE(40) / 2;
  const crossingCounts = new Set();
  for (let start = 0; start < sampleCount; start += Math.round(rate * .22) + rate / 10) {
    let crossings = 0;
    for (let i = start + 1; i < start + rate / 10; i++) {
      if (bytes.readInt16LE(44 + i * 2) > 0 && bytes.readInt16LE(44 + (i - 1) * 2) <= 0) crossings++;
    }
    crossingCounts.add(crossings);
  }
  assert.equal(crossingCounts.size, 2, 'deterministic test worker preserves both distinct speaker signals in the WAV');
});

function twoPageReadingPdf(second) {
  const stream = text => {
    const content = 'BT /F1 14 Tf 72 710 Td (' + text + ') Tj ET';
    return '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream';
  };
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    stream('Field guide to weather. This is the first page.'),
    stream(second),
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((value, index) => {
    const offset = pdf.length;
    pdf += (index + 1) + ' 0 obj\n' + value + '\nendobj\n';
    return offset;
  });
  const xref = pdf.length;
  pdf += 'xref\n0 8\n0000000000 65535 f \n' +
    offsets.map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('') +
    'trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(pdf);
}

test('a reading citation verifies and highlights its exact quote and opens the matching PDF page', async () => {
  const excerpt = 'Fog forms when moisture condenses near the ground.';
  await page.goto(url + '#/library');
  await page.getByTestId('file-input').setInputFiles({ name:'field-guide.pdf', mimeType:'application/pdf', buffer:twoPageReadingPdf(excerpt) });
  await page.getByRole('link', { name:'field-guide.pdf', exact:true }).click();
  const lesson = page.getByTestId('study-audio-lecture');
  await lesson.getByRole('button', { name:'Preview audio lesson' }).click();
  await lesson.getByLabel('Listening format').selectOption('podcast');
  await lesson.getByText('Ask a question before making audio', { exact:true }).click();
  await lesson.getByRole('textbox', { name:'Your question' }).fill('Where does fog form?');
  // Exact inflections match local fallback and need no downloaded model.
  await lesson.getByRole('button', { name:'Ask Study Forge' }).click();
  const citation = lesson.getByRole('link', { name:'Open highlighted passage (new tab)' });
  const href = await citation.getAttribute('href');
  assert.match(href, /[?&]cite=\d+\.\d+\.[0-9a-f]{8}$/);
  assert.doesNotMatch(href, /fog|moisture/iu);
  const [source] = await Promise.all([page.waitForEvent('popup'), citation.click()]);
  await source.getByTestId('cited-source').locator('mark').getByText(excerpt, { exact:true }).waitFor();
  await source.locator('canvas[data-rendered-page="2"]').waitFor();
  await source.getByRole('link', { name:'View PDF page 2' }).click();
  await source.getByLabel('PDF reader', { exact:true }).waitFor();
  await source.goto(href.replace(/[0-9a-f]{8}$/, '00000000'));
  await source.getByText(/This passage couldn’t be matched/).waitFor();
  assert.equal(await source.locator('mark').count(), 0);
  await source.close();
});

test('the host quizzes out loud, hears a spoken answer and brings a missed question back', async () => {
  // Stand-ins for the browser's voice and mic: speech ends at once and the test supplies what was heard.
  await page.addInitScript(() => {
    window.said = [];
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
      getVoices: () => [], cancel() {},
      speak: words => { window.said.push(words.text); setTimeout(() => words.onend?.()); },
    } });
    window.SpeechRecognition = class { start() { window.mic = this; } abort() {} };
  });
  await page.goto(url + '#/library');
  await page.reload();
  await page.getByTestId('file-input').setInputFiles({ name:'quiz.txt', mimeType:'text/plain',
    buffer:Buffer.from('## Water\nCondensation is the change of water vapor into liquid water.') });
  await page.getByRole('link', { name:'quiz.txt', exact:true }).click();
  const lesson = page.getByTestId('study-audio-lecture');
  await lesson.getByRole('button', { name:'Preview audio lesson' }).click();
  await lesson.getByLabel('Listening format').selectOption('podcast');
  await lesson.getByText('Quiz me on this chapter (no audio needed)', { exact:true }).click();
  const quiz = lesson.getByTestId('podcast-quiz');
  const hear = text => page.evaluate(said => window.mic.onresult({ results:[[{ transcript:said }]] }), text);
  await quiz.getByRole('button', { name:'Talk with the host' }).click();
  await quiz.getByText(/Listening… answer/).waitFor();
  await hear('I am not sure');
  await quiz.getByText('Not yet.').waitFor();
  await quiz.getByText(/Listening… say/).waitFor();
  await hear('next');
  await quiz.getByText(/one you missed earlier/).waitFor();
  await quiz.getByText(/Listening… answer/).waitFor();
  await hear('water vapor changing into liquid');
  await quiz.getByText('You got the key words.').waitFor();
  assert.equal(await page.evaluate(() => window.said[0]), 'What is Condensation?');
  await quiz.getByRole('button', { name:'See how I did' }).click();
  await quiz.getByText('You had 0 of 1 on the first try.').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

  await lesson.getByText('Make two-voice podcast audio for offline listening', { exact:true }).click();
  await lesson.getByRole('button', { name:'Make podcast audio file' }).click();
  const player = lesson.getByLabel('Generated study audio');
  await player.waitFor();
  await player.evaluate(audio => audio.play());
  // The end of the audio opens the quiz by itself.
  await lesson.getByRole('button', { name:'Close quiz' }).click();
  await lesson.getByRole('button', { name:'Pause and quiz me' }).waitFor();
});
