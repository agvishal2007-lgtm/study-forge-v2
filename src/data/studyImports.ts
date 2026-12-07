import { cleanLine, parseCards, parseQuestions, type PastedCard, type PastedQuestion, type PasteResult } from './pasteRules.ts';

export function parseCloze(text: string): PasteResult<PastedCard> {
  const items: PastedCard[] = [];
  const skipped: string[] = [];
  for (const source of text.split(/\r?\n/).filter((line) => line.trim())) {
    const line = cleanLine(source);
    const blanks = [...line.matchAll(/\{\{([^{}]+)\}\}/g)];
    if (blanks.length === 0 || blanks.some((match) => !match[1].trim())) { skipped.push(source); continue; }
    for (const [index, blank] of blanks.entries()) {
      let next = 0;
      const front = line.replace(/\{\{([^{}]+)\}\}/g, (_, answer: string) => next++ === index ? '_____' : answer.trim());
      if (front.trim() === '_____') { skipped.push(source); break; }
      items.push({ front, back: blank[1].trim() });
    }
  }
  return { items, skipped };
}

export function parseOutlineCards(text: string): PasteResult<PastedCard> {
  const items: PastedCard[] = [];
  const skipped: string[] = [];
  let heading = '';
  let facts: string[] = [];
  const flush = () => {
    if (heading && facts.length) items.push({ front: heading, back: facts.join('\n') });
    else if (heading) skipped.push(heading);
    heading = '';
    facts = [];
  };
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  for (let index = 0; index < lines.length; index++) {
    const raw = lines[index];
    const question = /^q(?:uestion)?\s*:\s*(.+)$/i.exec(cleanLine(raw));
    if (question) {
      const answer = /^a(?:nswer)?\s*:\s*(.+)$/i.exec(cleanLine(lines[index + 1] ?? ''));
      if (answer) { items.push({ front: question[1], back: answer[1] }); index++; }
      else skipped.push(raw.trim());
    } else if (/^\s*#{1,6}\s+/.test(raw)) {
      flush();
      heading = cleanLine(raw);
    } else if (raw.includes('{{')) {
      const cloze = parseCloze(raw);
      items.push(...cloze.items);
      skipped.push(...cloze.skipped);
    } else if (/\t|\s(?:—|–|-)\s|:\s/.test(raw.trim().replace(/^[-*•]\s+/, ''))) {
      const pairs = parseCards(raw);
      items.push(...pairs.items);
      skipped.push(...pairs.skipped);
    } else if (heading) facts.push(cleanLine(raw));
    else skipped.push(raw.trim());
  }
  flush();
  return { items, skipped };
}

export interface ImportedCheckpoint {
  title: string;
  teaching: string;
  example: string;
  explainPrompt: string;
  keyPoints: string[];
  questions: PastedQuestion[];
}

export function parseLesson(text: string): PasteResult<ImportedCheckpoint> {
  const items: ImportedCheckpoint[] = [];
  const skipped: string[] = [];
  let current: ImportedCheckpoint = { title: '', teaching: '', example: '', explainPrompt: '', keyPoints: [], questions: [] };
  let practice: string[] = [];
  let field: 'teaching' | 'example' | 'keyPoints' | 'practice' = 'teaching';
  const flush = () => {
    const parsed = parseQuestions(practice.join('\n'));
    current.questions = parsed.items;
    skipped.push(...parsed.skipped);
    current.teaching = current.teaching.trim();
    current.example = current.example.trim();
    if (current.title || current.teaching || current.example || current.keyPoints.length || current.questions.length) {
      items.push({ ...current, title: current.title || `Checkpoint ${items.length + 1}` });
    }
    current = { title: '', teaching: '', example: '', explainPrompt: '', keyPoints: [], questions: [] };
    practice = [];
    field = 'teaching';
  };
  for (const line of text.split(/\r?\n/)) {
    const checkpoint = /^\s*(?:#{2,3}\s+|checkpoint\s*:\s*)(.+)$/i.exec(line);
    const label = /^\s*(teaching|example|explain|key points?|practice)\s*:\s*(.*)$/i.exec(line);
    if (checkpoint) { flush(); current.title = checkpoint[1].trim(); }
    else if (label) {
      const [, kind, value] = label;
      switch (kind.toLowerCase()) {
        case 'practice': field = 'practice'; if (value) practice.push(value); break;
        case 'teaching': field = 'teaching'; current.teaching += `${value}\n`; break;
        case 'example': field = 'example'; current.example += `${value}\n`; break;
        case 'explain': field = 'teaching'; current.explainPrompt = value; break;
        case 'key point':
        case 'key points': field = 'keyPoints'; if (value) current.keyPoints.push(value); break;
      }
    } else if (field === 'practice') practice.push(line);
    else if (field === 'keyPoints') {
      if (line.trim()) current.keyPoints.push(cleanLine(line));
    } else current[field] += `${line}\n`;
  }
  flush();
  return { items, skipped };
}
