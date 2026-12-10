import type { Checkpoint, Lesson } from './types';

/** Exact provenance marker for identifying legacy test records; never infer from a title. */
export const SAMPLE_LESSON_SOURCE = 'Sample lesson written for Study Forge.';

export function isSampleLesson(checkpoints: readonly Pick<Checkpoint, 'sourceNote'>[]) {
  return checkpoints.length > 0 && checkpoints.every(checkpoint => checkpoint.sourceNote === SAMPLE_LESSON_SOURCE);
}

/** Keep old fixture data available for explicit recovery/cleanup, not for recommendations. */
export function withoutLegacySamples(lessons: Lesson[], checkpoints: Checkpoint[]) {
  const byLesson = new Map<string, Checkpoint[]>();
  for (const checkpoint of checkpoints) {
    const group = byLesson.get(checkpoint.lessonId);
    if (group) group.push(checkpoint);
    else byLesson.set(checkpoint.lessonId, [checkpoint]);
  }
  return lessons.filter(lesson => !isSampleLesson(byLesson.get(lesson.id) ?? []));
}
