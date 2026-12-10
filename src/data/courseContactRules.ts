export const COURSE_CONTACT_ROLES = ['Instructor', 'Teaching assistant', 'Other course contact'] as const;
export type CourseContactRole = (typeof COURSE_CONTACT_ROLES)[number];
export type CourseContactDraft = { role: CourseContactRole; name: string; email: string; officeHours?: string; location?: string };
export type CourseContact = CourseContactDraft & { id: string };

export const MAX_COURSE_CONTACTS = 20;
export const MAX_CONTACT_NAME = 120;
export const MAX_CONTACT_EMAIL = 254;
export const MAX_CONTACT_DETAIL = 240;

const mailPattern = /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+$/i;

export function courseEmail(value: string): string {
  const email = value.trim();
  if (!email || email.length > MAX_CONTACT_EMAIL || !mailPattern.test(email)) return '';
  const [local] = email.split('@');
  return local.length <= 64 && !local.startsWith('.') && !local.endsWith('.') && !email.includes('..') ? email : '';
}

const contactName = (value: string) => value.trim().replace(/\s+/gu, ' ').slice(0, MAX_CONTACT_NAME);

export function checkedCourseContact(draft: CourseContactDraft): CourseContactDraft {
  const name = contactName(draft.name);
  const email = courseEmail(draft.email);
  if (!COURSE_CONTACT_ROLES.includes(draft.role)) throw new Error('Choose a contact role.');
  if (draft.email.trim() && !email) throw new Error('Enter one valid email address, or leave it blank.');
  if (!name && !email) throw new Error('Enter a name or an email address.');
  const detail = (value: unknown) => typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ').slice(0, MAX_CONTACT_DETAIL) : '';
  const officeHours = detail(draft.officeHours), location = detail(draft.location);
  return { role: draft.role, name, email, ...(officeHours ? { officeHours } : {}), ...(location ? { location } : {}) };
}

export function cleanCourseContacts(raw: unknown): CourseContact[] {
  if (!Array.isArray(raw)) return [];
  const result: CourseContact[] = [];
  const seen = new Set<string>();
  for (const value of raw.slice(0, MAX_COURSE_CONTACTS)) {
    if (!value || typeof value !== 'object' || typeof value.id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(value.id) || seen.has(value.id) ||
      typeof value.name !== 'string' || typeof value.email !== 'string') continue;
    try {
      result.push({ id: value.id, ...checkedCourseContact(value) });
      seen.add(value.id);
    } catch { /* untrusted backup or synced data */ }
  }
  return result;
}

export const sameCourseContactName = (a: CourseContactDraft, b: CourseContactDraft) =>
  a.role === b.role && !!a.name && a.name.toLowerCase() === b.name.toLowerCase();

export const sameCourseContactEmail = (a: CourseContactDraft, b: CourseContactDraft) =>
  !!a.email && a.email.toLowerCase() === b.email.toLowerCase();

export function contactEmailLinks(address: string): { mail: string; gmail: string } | null {
  const email = courseEmail(address);
  if (!email) return null;
  // No subject or body is generated and no message is sent.
  const encoded = encodeURIComponent(email);
  const gmail = new URL('https://mail.google.com/mail/');
  gmail.search = new URLSearchParams({ view: 'cm', fs: '1', to: email }).toString();
  return { mail: `mailto:${encoded.replace(/%40/g, '@')}`, gmail: gmail.href };
}
