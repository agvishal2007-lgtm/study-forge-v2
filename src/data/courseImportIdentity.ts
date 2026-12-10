/** Course identity is different from section, registration number, grade, time, or room. */
export interface PrintedCourse {
  code: string;
  title: string;
  section: string;
}

const trim = (input: string) => input.trim().replace(/^[\s|:–—-]+|[\s|:–—-]+$/g, '');
const excluded = /^(?:advisory|announcements?|assignment|bell|block|break|campus|class|classroom|course|credits?|date|department|end|enrolled|grade|grading|homeroom|instructor|last|lunch|mark|meeting|page|passing|period|professor|registration|room|section|semester|start|status|student|teacher|term|time|total|units?)$/i;

export function collegeCourseIdentity(input: string): PrintedCourse | null {
  const line = input.trim().replace(/^#+\s*/, '');
  if (/https?:\/\/|@/.test(line)) return null;
  const labeled = /^(?:course|class)\s*(?:code|subject(?:\s+and\s+catalog)?|catalog(?:\s+number)?)?\s*[:–—]\s*/i;
  const raw = line.replace(labeled, '');
  // Rutgers-style, explicitly 2:3:3 digits (with supported subject or catalog suffix).
  const numeric = raw.match(/^(\d{2})\s*:\s*([\dA-Z]{3})\s*:\s*(\d{3}[A-Z]?)(?=$|[\s|:–—-])(.*)$/i);
  const letters = numeric ? null : raw.match(/^([a-z]{2,24})[ \t-]*(\d{2,4}[a-z]?)(?=$|[\s|:–—-])(.*)$/i);
  if (!numeric && !letters) return null;
  let code: string, rest: string;
  if (numeric) {
    code = numeric.slice(1, 4).join(':').toUpperCase();
    rest = numeric[4];
  } else {
    const [, subject, catalog, remainder] = letters!;
    const abbreviated = subject.length <= 8 && (subject === subject.toUpperCase() || labeled.test(line));
    if (excluded.test(subject) || (!abbreviated && !labeled.test(line) && (!/^[A-Z]/.test(subject) || subject.length < 4 || !trim(remainder)))) return null;
    if (catalog.replace(/\D/g, '').length < 3 && !abbreviated && !labeled.test(line)) return null;
    code = `${abbreviated ? subject.toUpperCase() : subject} ${catalog.toUpperCase()}`;
    rest = remainder;
  }
  const suffix = rest.match(/^\s*(?:-\s*|section\s*[:#]?\s*)([A-Z]?\d{1,3}[A-Z]?)(?=$|[\s|:–—-])/i)
    ?? rest.match(/\s+section(?:\s+number)?\s*[:#]?\s*([A-Z]?\d{1,3}[A-Z]?)\s*$/i);
  if (suffix) rest = rest.replace(suffix[0], '');
  const title = trim(rest);
  if (/\d{1,2}:\d{2}/.test(title)) return null;
  return { code, title, section: suffix?.[1] ?? '' };
}

export const schoolBreak = (value: string) => /^(?:(?:a|b|c|first|second|third|\d+)\s+)?(?:lunch(?:\s+(?:[a-z]|\d+))?|recess|passing(?:\s+(?:time|period))?|transition|free(?:\s+period)?|break|dismissal|no class|empty|-|–|—)$/i.test(value.trim());

export function schoolSubjectTitle(value: string): string {
  const title = trim(value).replace(/\s+/g, ' ');
  if (!title || schoolBreak(title) || title.length > 110 || !/[A-Za-z]{2}/.test(title) ||
      /@|https?:|\d{1,2}:\d{2}|^(?:room|instructor|teacher|period|block|grade|class number|registration|bell schedule|dismissal|credits?|section|status|enrolled|day)\b/i.test(title) ||
      /^(?:homeroom|advisory)(?:\s+[\dA-Z-]+)?$/i.test(title)) return '';
  return title;
}

export function schoolExplicitCode(value: string): string {
  // Only call this on a column or field explicitly labeled Course Code/SCED. A room
  // or grade in an adjacent unlabeled cell must never become a course code.
  const code = value.trim();
  return /^(?:\d{4,6}|[A-Z][A-Z0-9]*(?:[- ][A-Z0-9]+){0,2})$/i.test(code) &&
    /\d/.test(code) && code.length <= 18 ? code.toUpperCase() : '';
}
