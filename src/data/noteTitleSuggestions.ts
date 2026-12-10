import { plainNote } from './noteFormat';
import { noteTemplates } from './noteTemplates';
import type { Material, Note } from './types';

const MAX_TITLE = 72;
const compact = (text: string) => text.replace(/\s+/gu, ' ').trim();
const key = (text: string) => compact(text).replace(/[\p{P}\s]+$/gu, '').toLocaleLowerCase();
const generic = new Set([
  'note', 'notes', 'class notes', 'lecture notes', 'study notes', 'summary', 'overview',
  'conclusion', 'introduction', 'untitled note', 'unknown', 'todo', 'questions', 'definitions',
  'study excerpts', 'key points', 'takeaways', 'my notes',
  ...noteTemplates.flatMap(({ headings, label }) => [label, ...headings]),
].map(key));

function shorten(text: string, limit = MAX_TITLE): string {
  if (text.length <= limit) return text;
  const clipped = text.slice(0, limit - 1);
  return (clipped.replace(/\s+\S*$/u, '') || clipped).trimEnd() + '…';
}

export function classNoteTitle(courseId: string, notes: ReadonlyArray<Pick<Note, 'courseId' | 'title'>>): string {
  let last = 0;
  for (const note of notes) {
    if (note.courseId !== courseId) continue;
    const match = /^Lecture ([1-9]\d{0,5})$/iu.exec(compact(note.title));
    if (match) last = Math.max(last, Number(match[1]));
  }
  return `Lecture ${last + 1}`;
}

export function numberedLectureTitle(name: string): string | undefined {
  const stem = name.replace(/\.(?:webm|m4a|mp3|mp4|wav|wave|ogg|oga|ogv|opus|aac|flac|mov|mkv|avi)$/iu, '').trim();
  const match = /(?:^|[·:–—-]\s*)Lecture\s+#?([1-9]\d{0,5})$/iu.exec(stem);
  return match ? `Lecture ${match[1]}` : undefined;
}

/** Only reuse a number written on an actual attached audio/video file. */
export function linkedLectureTitle(file?: Pick<Material, 'kind' | 'mimeType' | 'name'>): string | undefined {
  if (!file || file.kind !== 'upload' || !/^(?:audio|video)\//iu.test(file.mimeType)) return undefined;
  return numberedLectureTitle(file.name);
}

/** Reuse the student's own words. Skip structural headings, links and generated source metadata. */
export function authoredNoteTitle(body: string): string | undefined {
  const lines = body.split(/\r?\n/u)
    .map(raw => ({ raw: raw.trim(), heading: /^\s*#{1,6}\s/u.test(raw) }))
    .filter(({ raw }) => raw && !/^(?:Reading source:|Study Forge (?:deck|practice):|https?:\/\/|\s*```)/iu.test(raw))
    .map(({ raw, heading }) => ({ heading, text: compact(plainNote(raw.replace(/^#{1,6}\s+/u, ''))) }))
    .filter(({ text }) => /\p{L}/u.test(text) && !generic.has(key(text)));
  const candidate = lines.find(({ heading, text }) => heading && text.length >= 3)
    ?? lines.find(({ text }) => text.length >= 12 && text.split(/\s+/u).length >= 2);
  if (!candidate) return undefined;
  // Prefer the first sentence when prose runs longer than a title.
  const title = candidate.heading ? candidate.text : candidate.text.split(/(?<=[.!?])\s+/u, 1)[0].replace(/[.!?]+$/u, '');
  return shorten(title);
}
