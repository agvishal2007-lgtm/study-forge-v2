import { isValidDate } from './plannerRules.ts';
import type { PlannerType } from './types';

export interface SyllabusItem {
  title: string;
  dueDate: string;
  type: PlannerType;
  points: number | null;
}

const months = 'January February March April May June July August September October November December'.split(' ');
const monthNames = months.map((month) => month.length === 3 ? month : `${month}|${month.slice(0, 3)}`).join('|');
const monthDate = new RegExp(`^(${monthNames})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?$`, 'i');

function syllabusDate(text: string, defaultYear: string): string {
  if (isValidDate(text)) return text;
  const numeric = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(text);
  const named = monthDate.exec(text);
  if (!numeric && !named) return '';
  const month = numeric?.[1] ?? String(months.findIndex((name) => name.slice(0, 3).toLowerCase() === named?.[1].slice(0, 3).toLowerCase()) + 1);
  const day = numeric?.[2] ?? named?.[2] ?? '';
  const year = numeric?.[3] ?? named?.[3] ?? defaultYear;
  if (!/^[1-9]\d{3}$/.test(year)) return '';
  const date = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  return isValidDate(date) ? date : '';
}

function itemType(title: string): PlannerType {
  if (/\b(quiz|quizzes)\b/i.test(title)) return 'Quiz';
  if (/^(?:the )?final$|\b(exam|midterm|test)\b/i.test(title)) return 'Exam';
  if (/\bpresentation\b/i.test(title)) return 'Presentation';
  if (/\bproject\b/i.test(title)) return 'Project';
  if (/^(read|reading)\b/i.test(title)) return 'Reading';
  return 'Assignment';
}

export const syllabusKey = (item: Pick<SyllabusItem, 'dueDate' | 'title'>) =>
  `${item.dueDate}\t${item.title.trim().replace(/\s+/g, ' ').toLowerCase()}`;

export function parseSyllabus(text: string, year: string, existing: Pick<SyllabusItem, 'dueDate' | 'title'>[]) {
  const seen = new Set(existing.map(syllabusKey));
  const items: SyllabusItem[] = [];
  const skipped: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^(?:[-*•]\s+|\d+[.)]\s+)/, '');
    if (!line || /^(?:assignment|title|task)\s*[,\t|]\s*(?:due\s*)?date\b/i.test(line)) continue;
    // For prose, require an explicit separator. Numbers and dates inside assignment titles stay intact.
    const columns = line.includes('\t') ? line.split('\t') : line.includes('|') ? line.replace(/^\||\|$/g, '').split('|') : line.split(/\s+[-–—]\s+|\s+due\s+/i);
    const cells = columns.map((cell) => cell.trim());
    const firstDate = syllabusDate(cells[0], year);
    const dueDate = cells.length >= 2 ? firstDate || syllabusDate(cells[1], year) : '';
    const title = firstDate ? cells[1] : cells[0];
    const pointsText = (cells[2] ?? '').replace(/\s*(?:points?|pts?\.?)$/i, '');
    const points = pointsText === '' ? null : Number(pointsText);
    if (!title || !dueDate || cells.length > 3 || (points !== null && (!/^\d+(?:\.\d+)?$/.test(pointsText) || !Number.isFinite(points)))) {
      skipped.push(line);
      continue;
    }
    const item = { title, dueDate, type: itemType(title), points };
    const key = syllabusKey(item);
    if (seen.has(key)) {
      skipped.push(`Duplicate: ${line}`);
      continue;
    }
    seen.add(key);
    items.push(item);
  }
  return { items, skipped };
}
