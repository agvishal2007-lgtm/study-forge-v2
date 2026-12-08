// A study recap is extractive: every source point is copied from the student's own material.
// The interleaved recall prompts are fixed scaffolding, not claims about the source.
const MAX_SOURCE = 60_000;
const MAX_POINTS = 5;
const MAX_POINT = 400;

export function recapPoints(source: string): { points: string[]; limited: boolean } {
  const limited = source.length > MAX_SOURCE;
  const text = source.slice(0, MAX_SOURCE);
  const excerpts: string[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/u);
  // Skip an arbitrarily cut-off line at the end rather than speaking a broken statement.
  if (limited && !text.endsWith('\n')) {
    const last = lines.pop() ?? '';
    const complete = last.match(/^[\s\S]*[.!?](?=\s)/u)?.[0];
    if (complete) lines.push(complete);
  }
  for (const line of lines) {
    const clean = line.trim().replace(/^(?:#{1,6}|[-*•])\s+/u, '').replace(/\s+/gu, ' ');
    for (const point of clean.split(/(?<=[.!?])\s+(?=[\p{Lu}\p{Lt}\d“"([])/u)) {
      if (point.length < 12 || point.length > MAX_POINT || !/[\p{L}\p{N}]/u.test(point)) continue;
      const key = point.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      excerpts.push(point);
    }
  }
  const points = excerpts.length <= MAX_POINTS ? excerpts
    : Array.from({ length: MAX_POINTS }, (_, index) => excerpts[Math.round(index * (excerpts.length - 1) / (MAX_POINTS - 1))]);
  return { points, limited };
}

export function recapScript(title: string, points: readonly string[], recall: boolean): string {
  if (!points.length) return '';
  const label = title.replace(/\s+/gu, ' ').trim() || 'your study material';
  return [
    `Quick review: ${label}.`,
    'Here are a few excerpts from the source.',
    ...points.map((point, index) => `Point ${index + 1}. ${point}`),
    ...(recall ? ['Now try this without looking. Say two ideas back in your own words. What would you check in the original?'] : []),
  ].join('\n\n');
}

export const readingRecapSupported = (name: string, type: string): boolean =>
  /\.(?:txt|md|markdown|csv|tsv|rtf|pdf|docx|xlsx)$/iu.test(name) || type === 'application/pdf' || type === 'text/plain';
