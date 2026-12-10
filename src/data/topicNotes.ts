import { plainNote } from './noteFormat.ts';
import { savedNoteSource } from './readingCards.ts';
import type { Note } from './types';
import { videoStudyText } from './videoNotes.ts';

export const TOPIC_NOTE_SOURCE_LIMIT = 10;
export const TOPIC_NOTE_EXCERPT_LIMIT = 4;
const SOURCE_CHAR_LIMIT = 120_000;
export const TOPIC_NOTES_INTRO = 'Excerpts selected from your class notes.';
const COMMON = new Set(['the', 'and', 'are', 'for', 'from', 'how', 'this', 'that', 'what', 'with', 'into', 'about', 'notes', 'topic']);
const words = (value: string) => value.normalize('NFKC').toLocaleLowerCase('en-US').match(/[\p{L}\p{N}]+/gu) ?? [];
const compact = (value: string) => value.trim().replace(/\s+/gu, ' ');

function readableLines(body: string) {
  return plainNote(videoStudyText(body.slice(0, SOURCE_CHAR_LIMIT))).split(/\r?\n/u)
    .map(compact)
    .filter((line) => /[\p{L}\p{N}]/u.test(line) && !/^(?:Study source:|Reading source:|https?:\/\/)/iu.test(line));
}

export const isBuiltTopicNote = (note: Pick<Note, 'noteKind'>) => note.noteKind === 'topic-excerpts';

export function topicNoteSources(notes: readonly Note[], courseId: string): Note[] {
  if (!courseId) return [];
  return notes.filter((note) => note.courseId === courseId && note.lectureMark !== 'heading' && !note.lectureSlide
    && !!savedNoteSource('/notes/' + note.id)
    && !isBuiltTopicNote(note)
    && readableLines(note.body).length > 0);
}

export interface TopicExcerptGroup {
  id: string;
  title: string;
  source: string;
  excerpts: readonly { id: string; text: string }[];
}

export function findTopicExcerpts(notes: readonly Note[], courseId: string, selectedIds: readonly string[], focus: string): TopicExcerptGroup[] {
  const significant = [...new Set(words(focus).filter((word) => !COMMON.has(word)))];
  if (!significant.length) return [];
  const selected = new Set(selectedIds.slice(0, TOPIC_NOTE_SOURCE_LIMIT));
  // Some older phones don't implement Intl.Segmenter. Keep the complete words of the original
  // sentences in the fallback too; don't cut a long passage in the middle of a word.
  const sentenceSegmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('en-US', { granularity: 'sentence' }) : null;
  const excerptLines = (line: string) => line.length <= 460 ? [line] : sentenceSegmenter
    ? [...sentenceSegmenter.segment(line)].map(({ segment }) => segment.trim())
    : (line.match(/.+?(?:[.!?](?=\s|$)|$)/gu) ?? [line]).map((part) => part.trim());
  const matchesFocus = (line: string) => {
    const content = new Set(words(line));
    return significant.every((word) => content.has(word));
  };
  return topicNoteSources(notes.filter((note) => selected.has(note.id)), courseId).flatMap((note) => {
    const lines = readableLines(note.body);
    const seen = new Set<string>();
    const snippets = lines.flatMap(excerptLines);
    const excerpts = snippets.filter((line) => {
      if (line.length > 1200 || seen.has(line) || !matchesFocus(line)) return false;
      seen.add(line);
      return true;
    }).slice(0, TOPIC_NOTE_EXCERPT_LIMIT).map((sample, index) => ({ id: note.id + ':' + index, text: sample }));
    return excerpts.length ? [{
      id: note.id,
      title: compact(note.title) || lines[0]?.slice(0, 80) || 'Untitled note',
      source: '/notes/' + note.id,
      excerpts,
    }] : [];
  });
}

export function buildTopicNoteBody(groups: readonly TopicExcerptGroup[], selectedIds: readonly string[]) {
  const selected = new Set(selectedIds);
  const sections = groups.flatMap((group) => {
    const excerpts = group.excerpts.filter((item) => selected.has(item.id));
    const source = savedNoteSource(group.source);
    return source && excerpts.length ? [
      '## ' + compact(group.title),
      'Study source: ' + source,
      excerpts.map((excerpt) => '- ' + compact(excerpt.text)).join('\n'),
    ].join('\n\n') : [];
  });
  return sections.length ? [TOPIC_NOTES_INTRO, ...sections].join('\n\n') : '';
}
