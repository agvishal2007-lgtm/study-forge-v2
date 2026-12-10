import type { Course, Material } from './types';

type CourseIdentity = Pick<Course, 'id' | 'name' | 'code'>;
type SavedMedia = Pick<Material, 'courseId' | 'name' | 'mimeType' | 'kind'>;

const mediaExtension = /\.(?:webm|m4a|mp3|mp4|wav|wave|ogg|oga|ogv|opus|aac|flac|mov|mkv|avi)$/i;

/** Recorder output and imported media share the same file store. Use only lecture-numbered media
 * filed in this course; do not count handouts, links, or lecture media in other courses. */
export function nextCourseRecordingTitle(course: CourseIdentity, materials: readonly SavedMedia[]): string {
  const prefix = course.code.trim() || course.name.trim();
  const currentLabels = [course.code, course.name].map((label) => label.trim().toLowerCase()).filter(Boolean);
  let highest = 0;
  for (const material of materials) {
    if (material.courseId !== course.id || material.kind !== 'upload') continue;
    if (!/^(audio|video)\//i.test(material.mimeType)
      && !((!material.mimeType || material.mimeType === 'application/octet-stream') && mediaExtension.test(material.name))) continue;
    const stem = material.name.replace(mediaExtension, '').trim();
    // Recognize our own separator even if the course was renamed, plus earlier manual titles
    // that use this course’s current code or name (or simply "Lecture N").
    const match = stem.match(/^(.*?)\s*lecture\s+#?(\d+)$/i);
    if (!match) continue;
    const label = match[1].trim().toLowerCase();
    if (label && !label.endsWith('·') && !currentLabels.includes(label.replace(/\s*[-–—:]$/, ''))) continue;
    const index = Number(match[2]);
    if (Number.isSafeInteger(index) && index < Number.MAX_SAFE_INTEGER) highest = Math.max(highest, index);
  }
  return `${prefix} · Lecture ${highest + 1}`;
}
