const MAX_POINTS = 10000;
const WORD = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;

export function readRubric(text) {
  const lines = text.trim().split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  if (lines.length < 1 || lines.length > 30) throw new Error('Enter 1 to 30 rubric criteria, one per line.');
  return lines.map(line => {
    const row = /^(?:(\d{1,5})\s*\|\s*)?(.+)$/u.exec(line);
    if (!row || (line.includes('|') && !row[1])) throw new Error('For a scored criterion, put whole points before the | sign.');
    const points = row[1] ? Number(row[1]) : null;
    if (points !== null && (points === 0 || points > MAX_POINTS)) throw new Error('Points must be between 1 and 10,000.');
    const label = row[2].trim();
    if (!label) throw new Error('Add a description for every criterion.');
    return { label, points };
  });
}

export function inspectDraft(label, text) {
  const words = text.match(WORD)?.length ?? 0;
  const clean = label.trim().replace(/[.!]$/u, '');
  const range = /^(\d[\d,]*)\s*(?:[-–—]|to)\s*(\d[\d,]*)\s+words$/iu.exec(clean);
  const minimum = /^(?:at least|minimum(?: of)?)\s+(\d[\d,]*)\s+words$/iu.exec(clean);
  const maximum = /^(?:at most|maximum(?: of)?)\s+(\d[\d,]*)\s+words$/iu.exec(clean);
  const amount = raw => Number(raw.replaceAll(',', ''));
  if (range || minimum || maximum) {
    const low = range || minimum ? amount((range ?? minimum)[1]) : 0;
    const high = range ? amount(range[2]) : maximum ? amount(maximum[1]) : Infinity;
    if (Number.isSafeInteger(low) && (high === Infinity || Number.isSafeInteger(high)) && high >= low && words > 0) {
      const evidence = `Approximate word count: ${words.toLocaleString('en-US')}.`;
      const next = words < low ? `Add at least ${low - words} words.` : words > high ? `Trim at least ${words - high} words.` : 'Within the stated range. Check any instructor rules about which sections count.';
      return { evidence, next };
    }
  }
  const quote = /^(?:include|use|mention)\s+[“"]([^”"]{2,100})[”"]$/iu.exec(clean)?.[1];
  if (quote) {
    const term = quote.toLowerCase();
    const match = text.split(/\r?\n/u).find(line => line.toLowerCase().includes(term));
    if (!match) return { evidence: 'No exact phrase match in the draft.', next: 'Check whether the instructor requires that exact wording before adding it.' };
    const start = Math.max(0, match.toLowerCase().indexOf(term) - 38);
    return { evidence: `Exact phrase found: “${match.slice(start, start + 155).trim()}”`, next: 'Check that the passage uses the phrase in the right context.' };
  }
  return { evidence: 'Needs your review. This tool cannot judge the quality of your argument, evidence, or citations.', next: 'Find the strongest paragraph for this criterion. If you can’t point to one, revise the draft in Google Docs.' };
}

export function scoreRange(rubric, values) {
  if (!rubric.length || rubric.some(row => row.points === null) || rubric.length !== values.length) return null;
  if (values.some((value, i) => value !== '' && (!/^\d+(?:\.\d+)?$/u.test(value) || Number(value) > rubric[i].points))) return null;
  const total = rubric.reduce((sum, row) => sum + row.points, 0);
  const scored = values.filter(value => value !== '').length;
  const low = values.reduce((sum, value) => sum + Number(value || 0), 0);
  const high = low + values.reduce((sum, value, i) => sum + (value === '' ? rubric[i].points : 0), 0);
  return { low: Math.round(low * 1000) / 1000, high: Math.round(high * 1000) / 1000, total, scored };
}
