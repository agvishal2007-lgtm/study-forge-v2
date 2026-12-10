import { courseEmail, type CourseContactDraft } from './courseContactRules.ts';

export type SyllabusContact = CourseContactDraft & { evidence: string };
const ROLE = '(?:(?:course|lead|primary) +)?(?:instructors?|professors?|teachers?|lecturers?|teaching +assistants?|TAs?)';
const roleField = new RegExp(`^(${ROLE})(?: +(name|e-?mail(?: +address)?))?(?:\\s*[:：–—]\\s*(.*)|(?:\\s{2,}|\\t+)(.*))?$`, 'iu');
const emailField = /^(?:e-?mail(?: address)?|contact e-?mail)\s*[:：–—]\s*(.*)$/iu;
const addressPattern = /[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z0-9-]+/gi;
const nameTokens = /^[\p{L}\p{M}.'’\-]+(?: +[\p{L}\p{M}.'’\-]+){1,8}$/u;
const notAName = /\b(?:and|or|contact|help|office|hours|location|room|department|questions?|information|to be announced|TBA|TBD|not assigned|mail|section|support|students?|center|university|staff|faculty)\b/iu;
const isAssistant = /teaching +assistant|^TAs?$/iu;
const contextField = /\s+(?:(?:office|drop-in) hours|office(?: location)?|meeting location|room|phone|pronouns|department)\s*[:：–—]/iu;
const detailField = /(?:^|[\s;|])((?:office|drop-in) hours|office(?: location)?|meeting location)\s*[:：–—]\s*(.*?)(?=\s*[;|]|\s+(?:(?:office|drop-in) hours|office(?: location)?|meeting location|phone|e-?mail)\s*[:：–—]|$)/giu;

function contactDetails(text: string) {
  const details: { officeHours?: string; location?: string } = {};
  for (const [, key, value] of text.matchAll(detailField)) {
    const clean = value.trim().slice(0, 240);
    if (!clean) continue;
    if (/hours/i.test(key)) details.officeHours ??= clean;
    else details.location ??= clean;
  }
  return details;
}

function candidateName(value: string): string {
  const name = value.replace(/(?:, +(?:Ph\.?D\.?|Ed\.?D\.?|DPhil|MA|MS|MFA|MBA|JD|MD|CPA))+$/iu, '').trim().replace(/^[-–—|,\s]+|[-–—|,\s]+$/gu, '').replace(/\s+/gu, ' ');
  return name.length <= 120 && nameTokens.test(name) && !notAName.test(name) ? name : '';
}

function values(value: string) {
  const beforeContext = value.split(contextField)[0].replace(/https?:\/\/\S+/giu, '');
  const addresses = [...new Map((beforeContext.match(addressPattern) ?? []).map(raw => {
    const clean = courseEmail(raw.replace(/[.]+$/g, ''));
    return [clean.toLowerCase(), clean] as const;
  }).filter(([key]) => key)).values()];
  const beforeAddress = beforeContext.split(/\s*[|;]\s*|\b(?:e-?mail(?: address)?|mailto)\s*:/iu)[0];
  return {
    name: candidateName(beforeAddress.split(addressPattern)[0].replace(/[<([{]+\s*$/u, '')),
    email: addresses.length === 1 ? addresses[0] : '',
    ambiguous: addresses.length > 1,
  };
}

/** Accept explicit contact labels and their adjoining values, never unrelated addresses elsewhere in the syllabus. */
export function suggestSyllabusContacts(text: string): { contacts: SyllabusContact[]; ambiguous: boolean } {
  const lines = text.slice(0, 200_000).split(/\r?\n/u).map(line => line.trim());
  const contacts: SyllabusContact[] = [];
  let active: (CourseContactDraft & { evidence: string[]; pending?: 'name' | 'email'; uncertainEmail?: boolean }) | undefined;
  let ambiguous = false;
  function flush() {
    if (active && (active.name || active.email) && contacts.length < 12) {
      const { role, name, email, evidence, officeHours, location } = active;
      if (!contacts.some(item => item.role === role && item.name.toLowerCase() === name.toLowerCase() && item.email.toLowerCase() === email.toLowerCase())) {
        contacts.push({ role, name, email, ...(officeHours ? { officeHours } : {}), ...(location ? { location } : {}), evidence: evidence.join('\n').slice(0, 360) });
      }
    }
    active = undefined;
  }
  function mergeEmail(parsed: ReturnType<typeof values>) {
    if (!active) return;
    if (parsed.ambiguous || (active.email && parsed.email && active.email.toLowerCase() !== parsed.email.toLowerCase())) {
      ambiguity();
    } else if (!active.uncertainEmail && parsed.email) active.email = parsed.email;
  }
  function ambiguity() {
    ambiguous = true;
    if (active) {
      active.email = '';
      active.uncertainEmail = true;
    }
  }
  for (const [index, line] of lines.entries()) {
    if (!line) {
      // DOCX can place an empty paragraph between fields. Never bridge multiple breaks.
      if (index > 0 && !lines[index - 1]) flush();
      continue;
    }
    if (line.length > 500) { flush(); continue; }
    const labeled = line.match(roleField);
    if (labeled) {
      const role = isAssistant.test(labeled[1]) ? 'Teaching assistant' : 'Instructor';
      const field = labeled[2]?.toLowerCase().startsWith('e') ? 'email' : 'name';
      const value = labeled[3] ?? labeled[4] ?? '';
      const parsed = values(value);
      const pairsWithPrevious = active && active.role === role &&
        (field === 'email' ? true : !active.name && !!active.email);
      if (!pairsWithPrevious) {
        flush();
        active = { role, name: '', email: '', evidence: [] };
      }
      if (!active) continue;
      active.evidence.push(line);
      if (field === 'name') active.name = parsed.name;
      mergeEmail(parsed);
      Object.assign(active, contactDetails(value));
      active.pending = value ? undefined : field;
      continue;
    }
    if (!active) continue;
    const labeledEmail = line.match(emailField);
    const details = contactDetails(line);
    const hasDetails = !!(details.officeHours || details.location);
    const parsed = values(labeledEmail?.[1] ?? line);
    if (active.pending === 'name' && parsed.name) {
      active.name = parsed.name;
      mergeEmail(parsed);
      active.evidence.push(line);
      active.pending = undefined;
      if (hasDetails) Object.assign(active, details);
    } else if (labeledEmail || ((active.pending === 'email' || !!active.name) && courseEmail(line))) {
      mergeEmail(parsed);
      active.evidence.push(line);
      active.pending = labeledEmail && !labeledEmail[1] ? 'email' : undefined;
      if (hasDetails) Object.assign(active, details);
    } else if (hasDetails && /^(?:(?:office|drop-in) hours|office(?: location)?|meeting location)\s*[:：–—]/iu.test(line)) {
      Object.assign(active, details);
      active.evidence.push(line);
    } else {
      // A new heading, department, support contact, or other prose ends the association.
      flush();
    }
  }
  flush();
  return { contacts, ambiguous };
}
