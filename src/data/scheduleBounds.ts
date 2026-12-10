import { isValidDate } from './plannerRules.ts';

export interface ScheduleBounds { first: string; last: string }
export const EMPTY_BOUNDS: ScheduleBounds = { first: '', last: '' };

export function validScheduleBounds(value: unknown): value is ScheduleBounds {
  const range = value as Partial<ScheduleBounds> | null;
  return typeof range?.first === 'string' && typeof range.last === 'string'
    && isValidDate(range.first) && isValidDate(range.last) && range.first <= range.last;
}

export function withinScheduleBounds(date: string, bounds?: ScheduleBounds): boolean {
  return !bounds || (bounds.first <= date && date <= bounds.last);
}

const DATE = '(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}/\\d{4}|[A-Za-z]{3,9}\\.? +\\d{1,2},? +\\d{4})';
const dateRange = new RegExp('^ *(' + DATE + ') *(?:[–—-]|to|through) *(' + DATE + ') *$', 'i');

function normalizeDate(raw: string): string {
  if (isValidDate(raw)) return raw;
  const slash = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const named = raw.match(/^([a-z]{3,9})\.? +(\d{1,2}),? +(\d{4})$/i);
  const names = ['january','february','march','april','may','june','july','august','september','october','november','december'];
  const m = named ? names.findIndex(x => x.startsWith(named[1].toLowerCase())) + 1 : 0;
  const pad = (v: string | number) => String(v).padStart(2, '0');
  return slash ? `${slash[3]}-${pad(slash[1])}-${pad(slash[2])}`
    : named && m ? `${named[3]}-${pad(m)}-${pad(named[2])}` : '';
}

/** Only explicit, document-wide dates qualify. A semester name or footer date isn't enough. */
export function printedScheduleBounds(source: string): ScheduleBounds | undefined {
  const choices = new Map<string, ScheduleBounds>();
  for (const line of source.split(/\r?\n/)) {
    const label = line.trim().match(/^(?:(?:school|academic) year|(?:fall|spring|summer|winter) (?:term|semester)|(?:term|semester|schedule|school year|academic year|grading period) dates)\s*:\s*(.+)$/i);
    const m = label?.[1].match(dateRange);
    if (!m) continue;
    const range = { first: normalizeDate(m[1]), last: normalizeDate(m[2]) };
    if (validScheduleBounds(range)) choices.set(range.first + '|' + range.last, range);
  }
  return choices.size === 1 ? choices.values().next().value : undefined;
}
