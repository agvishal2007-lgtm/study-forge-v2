const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const load = () => import('../src/data/transcriptExport.ts');
const transcript = { text: 'Corrected <topic>. Last point.', segments: [
  { id: 'a', startMs: 1234, endMs: 2345, text: 'Corrected <topic>.', originalText: 'Old words' },
  { id: 'b', startMs: 5000, endMs: 8001, text: 'Last point.' },
] };
test('exports every word of long transcripts instead of clipping chat-sized snippets', async () => {
  const { transcriptFile, transcriptPrintText, completeTimedPassages } = await load();
  const text = 'Knowledge '.repeat(20000) + 'The last word.';
  const record = { text, segments: transcript.segments };
  assert.equal(completeTimedPassages(record), null, 'mismatched segments cannot replace full text');
  assert.equal(await (await transcriptFile('Lecture', record, 'txt')).text(), 'Lecture\n\n' + text + '\n');
  assert.equal(transcriptPrintText(record), text);
});
test('timed exports use exact saved cue boundaries and the corrected words', async () => {
  const { transcriptFile, completeTimedPassages } = await load();
  assert.equal(completeTimedPassages(transcript).length, 2);
  assert.equal(completeTimedPassages({ ...transcript, segments: [{ ...transcript.segments[0], endMs: 0 }, transcript.segments[1]] }), null);
  const vtt = await (await transcriptFile('Lecture', transcript, 'vtt')).text();
  assert.match(vtt, /00:00:01\.234 --> 00:00:02\.345\nCorrected &lt;topic&gt;\./);
  assert.match(vtt, /00:00:05\.000 --> 00:00:08\.001\nLast point\./);
  assert.doesNotMatch(vtt, /Old words/);
  const markdown = await (await transcriptFile('Lesson #2', transcript, 'md')).text();
  assert.ok(markdown.startsWith('# Lesson \\#2'));
  assert.match(markdown, /00:00:05.*Last point/);
});
test('DOCX is valid OOXML with the original edited text, not a renamed text file', async () => {
  const { transcriptFile, exportName } = await load();
  const text = 'Lecture notes & topics. '.repeat(12000) + '<the end>';
  const blob = await transcriptFile('Lecture <title>', { text }, 'docx');
  const checked = execFileSync('python3', ['-c', `
import io,sys,zipfile,xml.etree.ElementTree as ET
z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))
assert set(z.namelist()) == {'[Content_Types].xml','_rels/.rels','word/document.xml'}
for path in z.namelist(): ET.fromstring(z.read(path))
t=[n.text for n in ET.fromstring(z.read('word/document.xml')).iter() if n.tag.endswith('}t')]
assert t[0]=='Lecture <title>'
assert t[1]=='Lecture notes & topics. '*12000+'<the end>'
print('valid')
`], {input: Buffer.from(await blob.arrayBuffer())});
  assert.equal(checked.toString().trim(), 'valid');
  assert.equal(exportName('A/B.mp4','docx'), 'A_B - Transcript.docx');
});
