// Turns the end of a failed test run into notes on GitHub's run page: each failing test and why.
import fs from 'node:fs';

const file = process.argv[2];
const text = file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
const start = text.lastIndexOf('failing tests:');
const blocks = start < 0 ? [] : text.slice(start).split(/\n(?=test at )/).slice(1);
// With no list of failures, something else stopped the run, so its last lines are the clue.
const notes = blocks.length ? blocks : [text.slice(-1500)];
const safe = (words) => words.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
for (const note of notes.slice(0, 9)) console.log(`::error title=Test failed::${safe(note.trim().slice(0, 1500))}`);
