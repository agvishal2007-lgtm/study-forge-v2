export type SyllabusGradeWeight = { name: string; weight: number; evidence: string };
export const gradeWeightKey = (name: string) => name.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();

const heading = /^(?:course\s+)?(?:grading(?:\s+(?:breakdown|weights?|components?|criteria|distribution))?|assessment\s+(?:breakdown|weights?|components?|distribution)|grade\s+(?:calculation|breakdown|weights?|distribution))\s*:?$/i;
const boundary = /^(?:letter grades?|grading scale|grade thresholds?|attendance policy|academic integrity|late work|course schedule|weekly schedule|office hours|expectations|required materials|course policies)\b/i;
const ordinary = /\b(?:assignments?|homework|tests?|exams?|finals?|midterms?|quizzes?|projects?|papers?|essays?|participation|attendance|presentations?|labs?|discussions?|activities|portfolio|problem sets?|journals?|worksheets?|readings?|practice|reflections?|coursework|reports?|practicum|performances?)\b/i;
const ignored = /\b(?:total|extra credit|bonus|minimum|threshold|drop|late|deduct|penalt(?:y|ies)|earn|receive|must|required|above|below|weight|percentage|of the|overall|\bgpa)\b/i;

/** Read explicit category percentages, never individual scores, grade thresholds, points or dates. */
export function suggestSyllabusGradeWeights(text: string): { rows: SyllabusGradeWeight[]; conflict: boolean } {
  const rows = new Map<string, SyllabusGradeWeight>();
  const conflicted = new Set<string>();
  let inSection = false;
  let nonRows = 0;
  for (const raw of text.split(/\r?\n/u).slice(0, 6000)) {
    const line = raw.trim().replace(/^(?:[-*•]\s+|\d+[.)]\s+)/u, '').replace(/^\|\s*|\s*\|$/gu, '');
    if (!line) continue;
    if (heading.test(line)) { inSection = true; nonRows = 0; continue; }
    if (boundary.test(line) || (/^\s*(?:category|assessment|component)\s*[|\t ]\s*(?:points?|weight)\b/i.test(line) && /points/i.test(line) && !/%|weight/i.test(line))) {
      inSection = false;
      continue;
    }
    if (/^(?:total|final total)\b/i.test(line)) { inSection = false; continue; }
    const pair = line.match(/^([^%]+?)\s*(?:[:|=–—-]\s*|\s+)(\d{1,3}(?:\.\d{1,2})?)\s*%$/u)
      ?? line.match(/^(\d{1,3}(?:\.\d{1,2})?)\s*%\s*(?:[:|=–—-]\s*|\s+)([^%]+)$/u)?.map((entry, i, parts) => i === 1 ? parts[2] : i === 2 ? parts[1] : entry);
    if (!pair) { if (++nonRows >= 3) inSection = false; continue; }
    const name = pair[1].trim().replace(/\s+/gu, ' ');
    const weight = Number(pair[2]);
    if ((!inSection && !ordinary.test(name)) || name.length > 75 || !/^\p{L}/u.test(name)
        || /[;.!?]|\d\s*\/\s*\d/u.test(name) || ignored.test(name) || name.split(' ').length > 8
        || /^(?:[A-F][+-]?|[A-F][+-]?\s+grade)$/iu.test(name) || weight <= 0 || weight > 100) continue;
    const key = gradeWeightKey(name);
    if (conflicted.has(key)) continue;
    if (rows.has(key) && rows.get(key)?.weight !== weight) {
      rows.delete(key);
      conflicted.add(key);
    } else if (!rows.has(key) && rows.size < 30) {
      rows.set(key, { name, weight, evidence: line });
      nonRows = 0;
    }
  }
  return { rows: [...rows.values()], conflict: conflicted.size > 0 };
}
