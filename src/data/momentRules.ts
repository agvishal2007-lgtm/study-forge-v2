import type { LectureMark, Note, TranscriptSegment } from './types';

/*
 * Notes pinned to moments in a recording (Genio-style). Pure rules, so they can be tested directly.
 */

export type MomentNote = Note & { atMs: number };

export const isMomentNote = (note: Note): note is MomentNote => typeof note.atMs === 'number';

export const LECTURE_MARKS: Record<LectureMark, string> = {
  heading: 'Heading', key: 'Key point', question: 'Question', review: 'Review later', example: 'Example',
};
export const isLectureMark = (value: unknown): value is LectureMark => typeof value === 'string' && Object.hasOwn(LECTURE_MARKS, value);
export const headingLabel = (note: MomentNote): string => note.body.split('\n').find(line => line.trim())?.trim()
  .replace(/^#{1,6}\s+/, '').slice(0, 120) || 'Untitled section';

export type LectureFilter = 'all' | 'unreviewed' | 'heading' | 'key' | 'question' | 'review' | 'example';
export function matchingLectureNotes(notes: MomentNote[], filter: LectureFilter) {
  return byMoment(notes).filter(note => {
    if (filter === 'all') return true;
    if (filter === 'unreviewed') return (note.lectureMark === 'question' || note.lectureMark === 'review') && !note.lectureReviewed;
    return note.lectureMark === filter;
  });
}
export type LectureSection = { heading: MomentNote; startMs: number; endMs: number | null };

export function lectureSections(notes: MomentNote[]): LectureSection[] {
  const headings = byMoment(notes.filter(note => note.lectureMark === 'heading' && Number.isFinite(note.atMs) && note.atMs >= 0));
  // Several heading marks at the same instant share the same next boundary.
  let endMs: number | null = null;
  const sections: LectureSection[] = [];
  for (let index = headings.length - 1; index >= 0; index--) {
    const heading = headings[index];
    const next = headings[index + 1];
    if (next && next.atMs > heading.atMs) endMs = next.atMs;
    sections.push({ heading, startMs: heading.atMs, endMs });
  }
  return sections.reverse();
}

export function inLectureSection(atMs: number, section: LectureSection) {
  return atMs >= section.startMs && (section.endMs === null || atMs < section.endMs);
}

export function overlapsLectureSection(segment: TranscriptSegment, section: LectureSection) {
  return segment.endMs > section.startMs && (section.endMs === null || segment.startMs < section.endMs);
}

export function lectureSectionStudyText(section: LectureSection, notes: MomentNote[], segments: TranscriptSegment[]) {
  const passages = segments.filter(segment => overlapsLectureSection(segment, section));
  const transcript = passages.map(segment => segment.text.trim()).filter(Boolean).join('\n\n');
  const noteText = byMoment(notes).filter(note =>
    note.lectureMark !== 'heading' && !note.lectureSlide && inLectureSection(note.atMs, section),
  ).map(note => note.body.trim()).filter(Boolean).join('\n\n');
  return {
    text: transcript || noteText,
    notice: transcript
      ? 'Uses saved transcript passages that touch this section. A passage can include words from either side of a heading. Check uncertain words against the recording.'
      : 'No timed transcript text here yet. This uses your written notes from this section.',
  };
}

/** 0:07, 12:05 or 1:02:09, the way a media player shows time. */
export function formatStamp(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

/** The passage being spoken at a moment, or the nearest one before it. */
export function segmentAt(segments: TranscriptSegment[], ms: number): TranscriptSegment | null {
  let found: TranscriptSegment | null = null;
  for (const segment of segments) {
    if (segment.startMs <= ms) found = segment;
    else break;
  }
  return found;
}

/**
 * The passage a note belongs to. Its own passage if that still exists; if the transcript was made
 * again, whichever passage now covers the note's moment. The note's time never changes.
 */
export function segmentForNote(note: Pick<Note, 'atMs' | 'segmentId'>, segments: TranscriptSegment[]): TranscriptSegment | null {
  if (note.segmentId) {
    const same = segments.find((segment) => segment.id === note.segmentId);
    if (same) return same;
  }
  return typeof note.atMs === 'number' ? segmentAt(segments, note.atMs) : null;
}

/** Notes in the order they happened in the lecture; notes made at the same moment by when they were written. */
export const byMoment = (notes: MomentNote[]) => [...notes].sort((a, b) => a.atMs - b.atMs || a.createdAt - b.createdAt);

/** Where a chosen bit of transcript text falls, so a note on it gets the right moment. */
export function momentOfSelection(segment: TranscriptSegment, text: string, chosen: string): number {
  const at = chosen ? text.indexOf(chosen) : -1;
  if (at <= 0 || text.length === 0) return segment.startMs;
  // Assume steady speech across the passage: good enough to land within a few seconds.
  return Math.round(segment.startMs + (segment.endMs - segment.startMs) * (at / text.length));
}

/** Notes with their timestamps and the words they were attached to, ready to save as a file. */
export function exportMoments(title: string, notes: MomentNote[], segments: TranscriptSegment[], format: 'md' | 'txt'): string {
  const lines: string[] = [format === 'md' ? `# ${title}` : title, '', format === 'md' ? '_Notes with timestamps from Study Forge_' : 'Notes with timestamps from Study Forge', ''];
  for (const note of byMoment(notes)) {
    const quote = note.quote || segmentForNote(note, segments)?.text || '';
    const mark = note.lectureSlide ? ` · Slide/page ${note.lectureSlide.page}` : note.lectureMark ? ` · ${LECTURE_MARKS[note.lectureMark]}${note.lectureReviewed ? ' (reviewed)' : ''}` : '';
    lines.push(format === 'md' ? `## ${formatStamp(note.atMs)}${mark}` : `[${formatStamp(note.atMs)}]${mark}`);
    if (quote) lines.push(format === 'md' ? `> ${quote.replace(/\n/g, '\n> ')}` : `  "${quote}"`);
    lines.push(note.body.trim() || (note.lectureSlide ? '' : '(no note written)'), '');
  }
  if (notes.length === 0) lines.push('No timestamped notes yet.');
  return lines.join('\n');
}
