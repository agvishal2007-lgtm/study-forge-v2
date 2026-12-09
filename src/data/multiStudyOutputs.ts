import { draftReadingQuiz, draftStudyNote, STUDY_NOTE_MAX_CHARS, type ReadingQuizQuestion, type StudyLine } from './readingMaterials.ts';
import { parseReadingCards, READING_MAX, studySource } from './readingCards.ts';
import type { PastedCard } from './pasteRules';

export type MultiStudyOutput = 'notes' | 'cards' | 'quiz' | 'exam' | 'summary';
export type MultiStudySource = { id: string; title: string; body: string; sourcePath: string };
type DraftRowBase = { source: MultiStudySource; label: string };
export type MultiStudyRow = DraftRowBase & (
  | { output: 'notes' | 'summary'; item: StudyLine }
  | { output: 'cards'; item: PastedCard }
  | { output: 'quiz' | 'exam'; item: ReadingQuizQuestion }
);
export type MultiStudyDraft = { output: MultiStudyOutput; rows: MultiStudyRow[]; missing: string[] };

const isUnlinkedPaste = (source: MultiStudySource) => source.id === 'paste:1' && source.sourcePath === '';

const sourceLabel = (value: string) => value.replace(/[\r\n\t]+/gu, ' ').trim().slice(0, 160) || 'Untitled source';

function makeRows(source: MultiStudySource, output: MultiStudyOutput): MultiStudyRow[] {
  // A saved reading can already be a Markdown outline. Try its teaching structure first;
  // if it yielded nothing, ignore decorative headings rather than dropping the whole source.
  const max = output === 'notes' || output === 'summary' ? STUDY_NOTE_MAX_CHARS : READING_MAX;
  const body = source.body.slice(0, max).replace(/^Study source: \S+\s*$/gmu, '');
  const unheaded = () => body.replace(/^#{1,6}[ \t]+.*$/gmu, '');
  if (output === 'cards') {
    const first = parseReadingCards(body).items;
    const items = first.length ? first : parseReadingCards(unheaded()).items;
    return items.map(item => ({ output, source, item, label: `${item.front} → ${item.back}` }));
  }
  if (output === 'quiz' || output === 'exam') {
    const first = draftReadingQuiz(body).items;
    const items = first.length ? first : draftReadingQuiz(unheaded()).items;
    return items.map(item => ({ output, source, item, label: `${item.prompt} — Answer: ${item.modelAnswer}` }));
  }
  const lines = draftStudyNote(body, { depth: output === 'notes' ? 'detailed' : 'compact' }).items;
  // A summary is short and extractive, not a fabricated synthesis or a long second set of notes.
  return lines.slice(0, output === 'summary' ? 4 : undefined).map(item => ({
    output, source, item, label: item.heading ? `${item.heading}: ${item.text}` : item.text,
  }));
}

export function buildMultiStudyDraft(sources: readonly MultiStudySource[], output: MultiStudyOutput): MultiStudyDraft {
  const queues: MultiStudyRow[][] = [];
  const missing: string[] = [];
  const seen = new Set<string>();
  for (const item of sources.slice(0, 12)) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const source = { ...item, title: sourceLabel(item.title), sourcePath: studySource(item.sourcePath) };
    if (!source.sourcePath && !isUnlinkedPaste(item)) { missing.push(`${source.title}: the original source link could not be verified.`); continue; }
    if (!source.body.trim()) { missing.push(`${source.title}: no readable source text was available.`); continue; }
    const rows = makeRows(source, output);
    if (!rows.length) missing.push(`${source.title}: no suitable ${output === 'cards' ? 'flashcards' : output === 'quiz' || output === 'exam' ? 'questions' : 'excerpts'} were found.`);
    else queues.push(rows);
    if (source.body.length > (output === 'notes' || output === 'summary' ? STUDY_NOTE_MAX_CHARS : READING_MAX)) {
      missing.push(`${source.title}: only part of this long source could be used. Add a shorter section for more coverage.`);
    }
  }
  if (sources.length > 12) missing.push('Only the first 12 selected sources were used.');
  const limit = output === 'notes' ? 72 : output === 'summary' ? 18 : 24;
  const rows: MultiStudyRow[] = [];
  // Round-robin gives every usable source an opportunity before any file dominates the output.
  for (let round = 0; rows.length < limit && queues.some(queue => round < queue.length); round++) {
    for (const queue of queues) {
      if (queue[round]) rows.push(queue[round]);
      if (rows.length >= limit) break;
    }
  }
  if (queues.reduce((sum, queue) => sum + queue.length, 0) > rows.length) missing.push(`The draft includes up to ${limit} results, shared across the selected sources.`);
  return { output, rows, missing };
}

export function multiStudyNoteBody(draft: MultiStudyDraft): string {
  const groups = new Map<string, { source: MultiStudySource; items: StudyLine[] }>();
  for (const row of draft.rows) {
    if (row.output !== 'notes' && row.output !== 'summary') continue;
    const existing = groups.get(row.source.id) ?? { source: row.source, items: [] };
    existing.items.push(row.item);
    groups.set(row.source.id, existing);
  }
  return [`# ${draft.output === 'summary' ? 'Source highlights' : 'Study excerpts'}`, ...[...groups.values()].flatMap(({ source, items }) => [
    '', `## ${sourceLabel(source.title)}`, '', ...(source.sourcePath ? [`Study source: ${studySource(source.sourcePath)}`, ''] : ['Pasted text (no original link provided).', '']),
    ...items.flatMap(line => [...(line.heading ? [`### ${line.heading}`] : []), `- ${line.text}`]),
  ])].join('\n');
}

/** Saves only approved preview rows and no original input is modified. */
export async function saveMultiStudyDraft(title: string, courseId: string | null, draft: MultiStudyDraft, minutes?: number): Promise<string> {
  const name = title.trim().slice(0, 180);
  if (!name || !draft.rows.length || draft.rows.some(row => row.output !== draft.output || (!studySource(row.source.sourcePath) && !isUnlinkedPaste(row.source)))) {
    throw new Error('Check the title, selected sources, and preview before saving.');
  }
  if (draft.output === 'notes' || draft.output === 'summary') {
    const { saveNote } = await import('./notes');
    const id = crypto.randomUUID();
    await saveNote({ id, title: name, body: multiStudyNoteBody(draft), courseId, topicId: null, materialId: null }, null);
    return `/notes/${id}`;
  }
  if (draft.output === 'cards') {
    const { saveImportedCards } = await import('./flashcards');
    const id = await saveImportedCards(name, courseId, draft.rows.flatMap(row => row.output === 'cards'
      ? [{ ...row.item, ...(row.source.sourcePath ? { sourceUrl: row.source.sourcePath } : {}) }] : []));
    return `/cards/${id}`;
  }
  const questions = draft.rows.flatMap(row => row.output === 'quiz' || row.output === 'exam'
    ? [{ ...row.item, source: row.source.sourcePath }] : []);
  if (draft.output === 'quiz') {
    const { saveReadingQuiz } = await import('./practice');
    const set = await saveReadingQuiz(name, courseId, 'Selected study materials', questions);
    return `/practice/${set.id}`;
  }
  const { beginExam } = await import('./exams');
  const startedAt = Date.now();
  const durationMinutes = typeof minutes === 'number' && Number.isInteger(minutes) && minutes > 0 && minutes <= 480 ? minutes : null;
  await beginExam({
    id: crypto.randomUUID(), name, courseId, durationMinutes, startedAt,
    endsAt: durationMinutes ? startedAt + durationMinutes * 60_000 : null,
    questionIds: questions.map(() => crypto.randomUUID()), answers: {}, position: 0,
  }, questions.map(question => ({ ...question, explanation: '', correctOption: null, options: [] })));
  return '/exams/run';
}
