/** The explicitly selected slide/PDF page at one moment in a recording. */
export interface LectureSlide {
  materialId: string;
  page: number;
}

export interface TimedLectureSlide {
  id: string;
  atMs: number;
  createdAt: number;
  lectureSlide?: LectureSlide;
}

const MAX_PAGE = 100_000;

export function validLectureSlide(value: unknown): value is LectureSlide {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<LectureSlide>;
  return typeof candidate.materialId === 'string' && /^[A-Za-z0-9_-]{1,180}$/.test(candidate.materialId)
    && typeof candidate.page === 'number' && Number.isSafeInteger(candidate.page)
    && candidate.page >= 1 && candidate.page <= MAX_PAGE;
}

export function slideMarkers<T extends TimedLectureSlide>(notes: T[]): (T & { lectureSlide: LectureSlide })[] {
  return notes.filter((note): note is T & { lectureSlide: LectureSlide } =>
    Number.isFinite(note.atMs) && note.atMs >= 0 && validLectureSlide(note.lectureSlide))
    .sort((a, b) => a.atMs - b.atMs || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

/** The most recently marked page still applies until the next mark, including after backward seeks. */
export function lectureSlideAt<T extends TimedLectureSlide>(ordered: T[], atMs: number): T | null {
  if (!Number.isFinite(atMs)) return null;
  let first = 0;
  let end = ordered.length;
  while (first < end) {
    const middle = Math.floor((first + end) / 2);
    if (ordered[middle].atMs <= atMs) first = middle + 1;
    else end = middle;
  }
  return first > 0 ? ordered[first - 1] : null;
}

export function lectureSlideLink(slide: LectureSlide): string {
  return `/files/${encodeURIComponent(slide.materialId)}?page=${slide.page}`;
}
