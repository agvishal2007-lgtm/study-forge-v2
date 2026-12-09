const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');

const port = process.env.SF_SOURCE_FORMATS_PORT || '4652';
const base = `http://localhost:${port}/`;
let server, browser, page;
before(async () => {
  server = spawn('npx', ['--no-install', 'vite', '--port', port, '--strictPort'], { stdio: 'ignore', detached: true });
  for (let attempt = 0; attempt < 100; attempt++) {
    try { if ((await fetch(base)).ok) break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  browser = await chromium.launch();
  page = await browser.newPage();
  // A same-origin empty page lets this exercise real IndexedDB and readers without onboarding.
  await page.route(base, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Source format fixture</title>' }));
  await page.goto(base);
});
after(async () => {
  await browser?.close();
  if (server?.pid) try { process.kill(-server.pid, 'SIGTERM'); } catch {}
});

test('real OpenDocument, EPUB, RTF and code fixtures retain readable source text', async () => {
  const fixtures = {
    'chapter.odt': /Chapter 2: Membranes[\s\S]*phospholipid bilayer/,
    'grades.ods': /Assignment\tScore[\s\S]*Quiz 1\t92[\s\S]*2\tMembranes/,
    'slides.odp': /What is a cell\?[\s\S]*Phospholipid bilayer/,
    'reader.epub': /Chapter 1: The Cell[\s\S]*Chapter 2: Membranes/,
    'biology.py': /def mitosis\(cell\):[\s\S]*return \[cell, cell\]/,
    'matrix/essay.rtf': /MATRIX-RTF An essay draft\./,
  };
  for (const [path, expected] of Object.entries(fixtures)) {
    const body = await page.evaluate(async ({ filename, encoded }) => {
      const { readStudyFile, canReadStudyFile, getUnifiedMaterialSource } = await import('/src/data/materialStudySource.ts');
      const { getDb } = await import('/src/data/db.ts');
      const db = await getDb();
      const blob = new Blob([Uint8Array.from(atob(encoded), char => char.charCodeAt(0))]);
      const id = 'fixture-' + filename.replaceAll('.', '-');
      const material = { id, name: filename, mimeType:'', size:blob.size, kind:'upload', status:'active', createdAt:1, courseId:null, topicId:null };
      if (!canReadStudyFile(material)) throw new Error('File rejected');
      await db.put('materials', material);
      await db.put('blobs', blob, id);
      const result = await getUnifiedMaterialSource(id);
      if (result.body !== await readStudyFile(blob, material)) throw new Error('Viewer text and unified citation offsets disagree');
      if (result.sourcePath !== '/files/' + id) throw new Error('Source link is missing');
      return result.body;
    }, { filename:path.split('/').at(-1), encoded:readFileSync(require('node:path').join(__dirname, 'fixtures', path)).toString('base64') });
    assert.match(body, expected, path);
  }
});

test('MP3 and MP4 automatically use exact saved transcript text and expose real segments', async () => {
  const outcome = await page.evaluate(async () => {
    const { getUnifiedMaterialSource, getMaterialStudySource } = await import('/src/data/materialStudySource.ts');
    const { getDb } = await import('/src/data/db.ts');
    const db = await getDb();
    const segments = [
      { id:'part-a', text:'Capillaries connect arteries and veins.', startMs:3000, endMs:5000 },
      { id:'part-b', text:'Blood exchanges oxygen at the capillaries.', startMs:5000, endMs:10000 },
    ];
    const names = ['lecture.mp3','lecture.mp4'];
    for (const name of names) await db.put('materials', {
      id:name, name, mimeType:'', kind:'upload', status:'active', createdAt:1, courseId:null, topicId:null,
    });
    let missing = '';
    try { await getUnifiedMaterialSource(names[0]); } catch (error) { missing = error.message; }
    const text = segments.map(part => part.text).join(' ');
    for (const materialId of names) await db.put('transcripts', { materialId, text, segments, updatedAt:2, createdAt:1, model:'fixtures' });
    return {
      missing, sources:await Promise.all(names.map(getUnifiedMaterialSource)),
      original:(await getMaterialStudySource(names[0],true)).body,
    };
  });
  assert.match(outcome.missing, /make a transcript first/);
  assert.ok(outcome.original.includes('\n\n'));
  for (const row of outcome.sources) {
    assert.equal(row.studySourceKind,'transcript');
    assert.ok(row.sourcePath.endsWith('?transcript=show'));
    assert.equal(row.transcriptSegments[1].startMs,5000);
    assert.equal(row.body,'Capillaries connect arteries and veins. Blood exchanges oxygen at the capillaries.');
  }
});

test('images reuse local OCR text only when present and do not trigger recognition automatically', async () => {
  const check = await page.evaluate(async () => {
    const { getUnifiedMaterialSource, readIndexedStudyPages } = await import('/src/data/materialStudySource.ts');
    const { getDb } = await import('/src/data/db.ts');
    const db = await getDb();
    const id = 'scanned-image';
    await db.put('materials',{ id, name:'scanned-image.png', mimeType:'image/png', kind:'upload', status:'active', createdAt:1 });
    await db.put('blobs',new Blob(['fixture bytes are not sent to OCR']),id);
    let missing = '';
    try { await getUnifiedMaterialSource(id); } catch (error) { missing = error.message; }
    const before = await readIndexedStudyPages(id);
    await db.put('fileText',{ materialId:id, status:'ok', pages:['Recognized local text.'] });
    const result = await getUnifiedMaterialSource(id);
    return {missing, before, result};
  });
  assert.match(check.missing, /Open Search to index/);
  assert.deepEqual(check.before,[]);
  assert.equal(check.result.extraction,'indexed-ocr');
  assert.equal(check.result.body,'Recognized local text.');
  assert.match(check.result.notice, /Check quotes and numbers/);
});
