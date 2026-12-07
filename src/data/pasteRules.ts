/*
 * Reading many flashcards or practice questions out of pasted text.
 *
 * Students copy lists from all kinds of places: a chat with an AI, a Quizlet export, a
 * spreadsheet, a Word document, a teacher's review sheet. Each writes pairs a little differently,
 * so this tries the common shapes in turn and keeps whatever it can't read, so the student can
 * see what was left out rather than having it vanish.
 */

export interface PastedCard { front: string; back: string }

export interface PastedQuestion {
  prompt: string;
  /** Answer choices for multiple choice; empty for a typed answer. */
  options: string[];
  correctOption: number | null;
  modelAnswer: string;
  explanation: string;
}

export interface PasteResult<T> {
  items: T[];
  /** Lines or blocks that couldn't be read as one, shown back to the student. */
  skipped: string[];
}

/** Markdown emphasis, list bullets and numbering that chat answers wrap around the real words. */
export function cleanLine(line: string): string {
  return line
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*(?:[-*•▪◦·]|\d{1,3}[.)]|#+)\s+/, '')
    .trim();
}

const lines = (text: string) => text.replace(/\r\n?/g, '\n').split('\n');

/** Splits text into blocks at blank lines. */
function blocks(text: string): string[][] {
  const out: string[][] = [];
  let current: string[] = [];
  for (const raw of lines(text)) {
    if (!raw.trim()) {
      if (current.length) out.push(current);
      current = [];
    } else {
      current.push(raw);
    }
  }
  if (current.length) out.push(current);
  return out;
}

const HEADER = /^(front|term|word|question|q|prompt|concept|key term)$/i;
const FRONT_LABEL = /^(?:q(?:uestion)?|front|term|word|prompt)\s*\d*\s*[:.)\-–]\s*/i;
const BACK_LABEL = /^(?:a(?:nswer)?|back|definition|def|meaning)\s*[:.)\-–]\s*/i;
// Tried in this order: the clearest separators first, so "Assets = Liabilities + Equity" on the
// back side isn't split at its equals sign when the pair itself uses a dash.
const SEPARATORS = ['\t', ' :: ', ' — ', ' – ', ' - ', ' | ', ': ', ' = ', ' -> ', ' → '];

function tableRows(text: string): string[][] | null {
  const rows = lines(text).map((line) => line.trim()).filter((line) => line.startsWith('|'));
  if (rows.length < 2) return null;
  const cells = rows
    .filter((row) => !/^\|[\s:|-]+\|?$/.test(row))
    .map((row) => row.replace(/^\||\|$/g, '').split('|').map((cell) => cleanLine(cell)));
  if (cells.length && HEADER.test(cells[0][0] ?? '')) cells.shift();
  return cells;
}

/** Reads flashcards from pasted text. */
export function parseCards(text: string): PasteResult<PastedCard> {
  const items: PastedCard[] = [];
  const skipped: string[] = [];
  if (!text.trim()) return { items, skipped };

  // A Markdown table, as chat assistants often give.
  const table = tableRows(text);
  if (table && table.length > 0) {
    for (const row of table) {
      if (row.length >= 2 && row[0] && row[1]) items.push({ front: row[0], back: row.slice(1).filter(Boolean).join(' — ') });
      else if (row.join('').trim()) skipped.push(row.join(' | '));
    }
    return { items, skipped };
  }

  const all = lines(text).filter((line) => line.trim());

  // Labelled pairs: "Q: …" then "A: …", or "Front: …" then "Back: …". An answer can run over lines.
  if (all.some((line) => FRONT_LABEL.test(cleanLine(line))) && all.some((line) => BACK_LABEL.test(cleanLine(line)))) {
    let front = '';
    let back: string[] = [];
    let inBack = false;
    const flush = () => {
      if (front && back.join(' ').trim()) items.push({ front, back: back.join('\n').trim() });
      else if (front) skipped.push(front);
      front = ''; back = []; inBack = false;
    };
    for (const raw of all) {
      const line = cleanLine(raw);
      if (FRONT_LABEL.test(line)) { flush(); front = line.replace(FRONT_LABEL, '').trim(); }
      else if (BACK_LABEL.test(line) && front) { inBack = true; back.push(line.replace(BACK_LABEL, '').trim()); }
      else if (inBack) back.push(line);
      else if (front) front = `${front} ${line}`;
      else skipped.push(line);
    }
    flush();
    return { items, skipped };
  }

  // One pair per line, with the same separator on most lines.
  const cleaned = all.map((line) => (line.includes('\t') ? line.replace(/^\s*(?:[-*•]|\d{1,3}[.)])\s+/, '') : cleanLine(line)));
  const separator = SEPARATORS.find((sep) => cleaned.filter((line) => line.includes(sep)).length >= Math.max(1, Math.ceil(cleaned.length * 0.6)));
  if (separator) {
    for (const line of cleaned) {
      const at = line.indexOf(separator);
      const front = at > 0 ? cleanLine(line.slice(0, at)) : '';
      const back = at > 0 ? line.slice(at + separator.length).trim() : '';
      if (front && back) items.push({ front, back });
      else skipped.push(line);
    }
    return { items, skipped };
  }

  // Blocks split by blank lines: the first line is the front, the rest is the back.
  const parts = blocks(text);
  if (parts.length > 1 && parts.every((part) => part.length >= 2)) {
    for (const part of parts) items.push({ front: cleanLine(part[0]), back: part.slice(1).map(cleanLine).join('\n') });
    return { items, skipped };
  }

  // Last try: lines in pairs, front then back.
  if (cleaned.length >= 2 && cleaned.length % 2 === 0) {
    for (let i = 0; i < cleaned.length; i += 2) items.push({ front: cleaned[i], back: cleaned[i + 1] });
    return { items, skipped };
  }
  return { items, skipped: cleaned };
}

const OPTION = /^\s*\(?([A-Ha-h])[).:]\s+(.+)$/;
const ANSWER = /^\s*(?:correct answer|answer|ans|key)\s*[:.\-–]\s*(.+)$/i;
const EXPLANATION = /^\s*(?:explanation|why|reason)\s*[:.\-–]\s*(.+)$/i;
const QUESTION_START = /^\s*(?:(?:q(?:uestion)?\s*)?\d{1,3}\s*[.):]|q(?:uestion)?\s*[:.])\s*/i;
const KEY_HEADING = /^\s*(?:answer key|answers)\s*:?\s*$/i;
const KEY_ENTRY = /(\d{1,3})\s*[.):\-]\s*\(?([A-Ha-h])\)?(?=\s|,|;|$)/g;

/** Reads practice questions: numbered or blank-line separated, with choices, answers and an optional answer key. */
export function parseQuestions(text: string): PasteResult<PastedQuestion> {
  const items: PastedQuestion[] = [];
  const skipped: string[] = [];
  if (!text.trim()) return { items, skipped };

  // An answer key at the end ("Answer key: 1. B 2. D") answers questions that have none of their own.
  const all = lines(text);
  const keyAt = all.findIndex((line) => KEY_HEADING.test(cleanLine(line)) || /^\s*answer key\s*:/i.test(line));
  const key = new Map<number, string>();
  let body = all;
  if (keyAt >= 0) {
    const keyText = all.slice(keyAt).join(' ').replace(/^\s*answer key\s*:?|^\s*answers\s*:?/i, ' ');
    for (const match of keyText.matchAll(KEY_ENTRY)) key.set(Number(match[1]), match[2].toUpperCase());
    body = all.slice(0, keyAt);
  }

  // Group lines into questions: a new one starts at a number or "Q:", or after a blank line.
  const groups: { number: number | null; lines: string[] }[] = [];
  let current: { number: number | null; lines: string[] } | null = null;
  let blank = false;
  for (const raw of body) {
    if (!raw.trim()) { blank = true; continue; }
    const plain = raw.replace(/\*\*(.+?)\*\*/g, '$1').trim();
    const starts = QUESTION_START.test(plain) && !OPTION.test(plain);
    if (!current || starts || (blank && !OPTION.test(plain) && !ANSWER.test(plain) && !EXPLANATION.test(plain))) {
      const number = plain.match(/^\s*(?:q(?:uestion)?\s*)?(\d{1,3})/i);
      current = { number: number ? Number(number[1]) : null, lines: [] };
      groups.push(current);
    }
    current.lines.push(plain);
    blank = false;
  }

  groups.forEach((group, index) => {
    let prompt = '';
    const options: string[] = [];
    let marked: number | null = null;
    let answer = '';
    let explanation = '';
    // A lone "A:" under an explicit "Q:" is a short answer. When other lettered choices are
    // present, the same marker still identifies option A in a multiple-choice question.
    const labelledShort = /^q(?:uestion)?\s*:/i.test(group.lines[0]) &&
      group.lines.slice(1).filter((line) => OPTION.test(line)).length === 1;
    for (const [at, line] of group.lines.entries()) {
      const option = line.match(OPTION);
      const answered = line.match(ANSWER) ?? (labelledShort ? line.match(/^a:\s*(.+)$/i) : null);
      const why = line.match(EXPLANATION);
      if (at === 0) { prompt = line.replace(QUESTION_START, '').trim(); continue; }
      if (answered) answer = answered[1].trim();
      else if (why) explanation = why[1].trim();
      else if (option) {
        let choice = option[2].trim();
        // A choice can be marked right with a star, a check or "(correct)".
        if (/\s*(?:\(correct\)|✓|✔|\*)\s*$/i.test(choice) || /^\*\s*/.test(choice)) {
          marked = options.length;
          choice = choice.replace(/\s*(?:\(correct\)|✓|✔|\*)\s*$/i, '').replace(/^\*\s*/, '').trim();
        }
        options.push(choice);
      } else if (explanation) explanation = `${explanation} ${line}`;
      else if (answer) answer = `${answer} ${line}`;
      else if (options.length === 0) prompt = `${prompt} ${line}`;
    }
    if (!answer) answer = key.get(group.number ?? index + 1) ?? '';

    let correctOption: number | null = null;
    if (options.length >= 2) {
      const letter = answer.match(/^\(?([A-Ha-h])\)?(?:[).:\s]|$)/);
      if (letter) correctOption = letter[1].toUpperCase().charCodeAt(0) - 65;
      else if (answer) correctOption = options.findIndex((option) => option.toLowerCase() === answer.toLowerCase());
      if (correctOption === null || correctOption < 0 || correctOption >= options.length) correctOption = marked;
    }

    if (!prompt) { skipped.push(group.lines.join(' ')); return; }
    if (options.length >= 2) {
      if (correctOption === null) { skipped.push(`${prompt} (no correct answer marked)`); return; }
      items.push({ prompt, options, correctOption, modelAnswer: '', explanation });
      return;
    }
    if (!answer) {
      // "Question - answer" on one line, as a short answer.
      const pair = parseCards(prompt).items[0];
      if (pair && group.lines.length === 1) { items.push({ prompt: pair.front, options: [], correctOption: null, modelAnswer: pair.back, explanation: '' }); return; }
      skipped.push(`${prompt} (no answer found)`);
      return;
    }
    items.push({ prompt, options: [], correctOption: null, modelAnswer: answer, explanation });
  });
  return { items, skipped };
}
