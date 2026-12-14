// Smart Add is one way to start anything. It suggests where the new thing belongs by reading the
// screen the student is on, and it never decides for them: every suggestion can be corrected.
import type { Course, Topic } from './types.ts';

export type AddKind = 'link' | 'file' | 'note' | 'todo' | 'deck' | 'questions' | 'recording' | 'course' | 'topic' | 'assignment' | 'event';

export interface AddChoice {
  kind: AddKind;
  label: string;
  /** What the student gets, in their own words. */
  hint: string;
  /** Some things have nowhere to live until there is a course to put them in. */
  needsCourse: boolean;
}

export const ADD_GROUPS = [
  { label: 'Capture', kinds: ['file', 'link', 'note', 'recording'] },
  { label: 'Plan', kinds: ['todo', 'assignment', 'event'] },
  { label: 'Learn and review', kinds: ['deck', 'questions'] },
  { label: 'Organize', kinds: ['topic', 'course'] },
] satisfies { label: string; kinds: AddKind[] }[];

export const ADD_CHOICES: AddChoice[] = [
  { kind: 'file', label: 'File', hint: 'Upload or choose a file from this device.', needsCourse: false },
  { kind: 'link', label: 'Link', hint: 'Save a page, reading, or document address.', needsCourse: false },
  { kind: 'note', label: 'Note', hint: 'Write something now.', needsCourse: false },
  { kind: 'recording', label: 'Recording', hint: 'Record a lecture or a thought.', needsCourse: false },
  { kind: 'todo', label: 'To-do', hint: 'Write down a quick task, with a date if you want.', needsCourse: false },
  { kind: 'assignment', label: 'Assignment', hint: 'Keep instructions, deadlines, and work together.', needsCourse: false },
  { kind: 'event', label: 'Calendar event', hint: 'Add an event, class, appointment, or study block.', needsCourse: false },
  { kind: 'deck', label: 'Flashcards', hint: 'Start a deck.', needsCourse: false },
  { kind: 'questions', label: 'Question set', hint: 'Start a set to practice with.', needsCourse: false },
  { kind: 'topic', label: 'Topic', hint: 'Add a chapter, week, or unit.', needsCourse: true },
  { kind: 'course', label: 'Course', hint: 'Start a new course.', needsCourse: false },
];

export const ADD_LABEL: Record<AddKind, string> = Object.fromEntries(
  ADD_CHOICES.map((choice) => [choice.kind, choice.label]),
) as Record<AddKind, string>;

/** The course the address itself names. Anything else is a guess and is treated as one. */
export function courseFromPath(pathname: string): string | null {
  const match = /^\/courses\/([^/?#]+)/.exec(pathname);
  try { return match ? decodeURIComponent(match[1]) : null; }
  catch { return null; }
}

export interface Place {
  courseId: string | null;
  topicId: string | null;
}

/**
 * Where to suggest filing the new thing. The screen the student is looking at wins; otherwise the
 * place they last filed something. A suggestion is only offered if it still exists and is still in
 * use, so a binned or archived course is never proposed, and a topic must belong to the course.
 */
export function suggestPlace(
  { pathname, context, remembered, courses, topics }:
  { pathname: string; context?: Place | null; remembered?: Place | null; courses: Course[]; topics: Topic[] },
): Place {
  const usable = (id: string | null) => Boolean(id) && courses.some((course) => course.id === id && course.status === 'active');
  const fromPath = courseFromPath(pathname);
  const courseId = usable(fromPath) ? fromPath
    : usable(context?.courseId ?? null) ? context!.courseId
      : usable(remembered?.courseId ?? null) ? remembered!.courseId : null;
  // Prefer the current file/filter's topic. Don't carry a remembered topic across courses.
  const topicId = context?.courseId === courseId && context.topicId
    ? context.topicId : remembered?.courseId === courseId ? remembered?.topicId ?? null : null;
  const topic = topics.find((entry) => entry.id === topicId && entry.courseId === courseId && entry.status === 'active');
  return { courseId, topicId: topic ? topic.id : null };
}

/**
 * The address that makes this kind of thing, carrying the place with it so the student doesn't
 * have to say twice where it belongs. Files, links and notes are made in the dialog itself.
 */
export function destination(kind: AddKind, place: Place): string | null {
  const course = place.courseId ? `course=${encodeURIComponent(place.courseId)}` : '';
  const topic = place.topicId ? `topic=${encodeURIComponent(place.topicId)}` : '';
  const query = [course, topic].filter(Boolean).join('&');
  const withQuery = (path: string, keep = query) => (keep ? `${path}?${keep}` : path);
  switch (kind) {
    case 'deck': return withQuery('/cards', course);
    case 'questions': return withQuery('/practice', course);
    // Made in the dialog itself: the full planner form was overwhelming for writing down a task.
    case 'todo': return null;
    case 'recording': return withQuery('/record');
    case 'assignment': return withQuery('/planner/new', course);
    case 'event': return withQuery('/calendar/event/new', course);
    case 'course': return '/courses';
    case 'topic': return place.courseId ? `/courses/${encodeURIComponent(place.courseId)}` : null;
    default: return null;
  }
}
