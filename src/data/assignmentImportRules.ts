import { isValidDate } from './plannerRules.ts';

export const MAX_ASSIGNMENT_TEXT = 24_000;

export interface AssignmentDraft {
  title: string;
  dueDate: string;
  instructions: string;
  rubric: string;
  sourceUrl: string;
  courseId: string;
  dateNeedsReview: boolean;
}

/** Source evidence, never a URL to execute. Do not retain pasted embedded credentials. */
export function assignmentSource(raw: string): string | null {
  const text = raw.trim();
  if (!text || text.length > 2048) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:' || url.username || url.password || !url.hostname.includes('.')) return null;
    // Public/private page links sometimes carry secrets. Keep a stable page address, not its
    // queries or anchors. A quiz or course link that needs one can stay in pasted instructions.
    url.search = '';
    url.hash = '';
    return url.href;
  } catch { return null; }
}

const months = 'January February March April May June July August September October November December'.split(' ');
const dateName = new RegExp('^(' + months.map((m) => m.length === 3 ? m : m + '|' + m.slice(0, 3)).join('|') + ')\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})$', 'i');

function clearDate(text: string): string {
  if (isValidDate(text)) return text;
  const named = dateName.exec(text);
  if (!named) return '';
  const month = months.findIndex((m) => m.slice(0, 3).toLowerCase() === named[1].slice(0, 3).toLowerCase()) + 1;
  const date = named[3] + '-' + String(month).padStart(2, '0') + '-' + named[2].padStart(2, '0');
  return isValidDate(date) ? date : '';
}

/** Propose only things the source explicitly labels. Nothing from the page becomes an action. */
export function draftAssignment(raw: string, sourceUrl = '', courseId = ''): AssignmentDraft {
  const lines = raw.slice(0, MAX_ASSIGNMENT_TEXT).replace(/\r\n?/g, '\n').split('\n');
  const instructions: string[] = [];
  const rubric: string[] = [];
  let section = instructions;
  let title = '';
  let dateNeedsReview = false;
  const dates = new Set<string>();
  for (const line of lines) {
    const field = /^(assignment title|title|due(?: date)?|deadline|instructions?|requirements?|rubric|grading criteria)\s*:\s*(.*)$/i.exec(line.trim());
    if (!field) { section.push(line); continue; }
    const name = field[1].toLowerCase();
    const value = field[2].trim();
    if (name === 'title' || name === 'assignment title') {
      if (!title) title = value.slice(0, 160);
    } else if (name.startsWith('due') || name === 'deadline') {
      const date = clearDate(value);
      if (date) dates.add(date);
      else if (value) { dateNeedsReview = true; instructions.push(line); }
    } else {
      section = name === 'rubric' || name === 'grading criteria' ? rubric : instructions;
      if (value) section.push(value);
    }
  }
  dateNeedsReview ||= dates.size > 1;
  return {
    title,
    dueDate: dates.size === 1 && !dateNeedsReview ? [...dates][0] : '',
    instructions: instructions.join('\n').trim(),
    rubric: rubric.join('\n').trim(),
    sourceUrl: assignmentSource(sourceUrl) ?? '',
    courseId,
    dateNeedsReview,
  };
}

export function assignmentDetails(draft: AssignmentDraft): string {
  return [
    draft.instructions,
    draft.rubric && 'Rubric:\n' + draft.rubric,
    draft.sourceUrl && 'Source: ' + draft.sourceUrl,
  ].filter(Boolean).join('\n\n');
}
