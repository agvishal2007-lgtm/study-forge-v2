/** Shared interpretation of the visible Course filter. Empty means all; 'none' means unfiled. */
export function matchesCourseScope(courseId: string | null, scope: string): boolean {
  return !scope || (scope === 'none' ? !courseId : courseId === scope);
}

/** Carry the course filter into another same-app tool without touching existing parameters. */
export function scopedPath(path: string, scope: string): string {
  if (!scope) return path;
  const [address, query = ''] = path.split('?', 2);
  const params = new URLSearchParams(query);
  params.set('course', scope);
  return `${address}?${params}`;
}
