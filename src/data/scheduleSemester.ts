/** A printed heading can suggest a semester name, but cannot supply meeting dates. */
export function printedSemesterName(input: string): string {
  const seasons: Record<string, string> = { fall: 'Fall', autumn: 'Fall', spring: 'Spring', summer: 'Summer', winter: 'Winter' };
  const found = new Set<string>();
  for (const raw of input.split(/\r?\n/)) {
    const line = raw.trim().replace(/^(?:(?:academic\s+)?(?:term|semester)\s*[:–—-]\s*)/i, '');
    const seasonFirst = line.match(/^(fall|autumn|spring|summer|winter)\s+(20\d{2})(?:\s+semester)?$/i);
    const yearFirst = line.match(/^(20\d{2})\s+(fall|autumn|spring|summer|winter)(?:\s+semester)?$/i);
    if (seasonFirst) found.add(seasons[seasonFirst[1].toLowerCase()] + ' ' + seasonFirst[2]);
    if (yearFirst) found.add(seasons[yearFirst[2].toLowerCase()] + ' ' + yearFirst[1]);
  }
  return found.size === 1 ? [...found][0] : '';
}

export const normalizedSemesterName = (name: string) => {
  const cleaned = name.trim().replace(/\s+/g, ' ');
  return (printedSemesterName(cleaned) || cleaned).toLowerCase();
};

/** Match uniquely within the list already scoped by the student's semester choice. */
export function matchingSemesterCourses<T extends { code: string; name: string }>(
  courses: readonly T[], code: string, name: string,
): T[] {
  const normalizeCode = (value: string) => value.trim().replace(/[\s-]+/g, '').toLowerCase();
  const normalizeName = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();
  return courses.filter(course => code
    ? normalizeCode(course.code) === normalizeCode(code)
    : Boolean(name.trim()) && normalizeName(course.name) === normalizeName(name));
}
