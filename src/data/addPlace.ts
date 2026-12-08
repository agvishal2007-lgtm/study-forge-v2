import { CURRENT_DB, getActiveAccount } from './account';
import type { Place } from './smartAddRules';

/**
 * The last place a student filed something, kept on the device so Smart Add can suggest it next
 * time. It is only ever a suggestion, and a blocked or private store simply means no suggestion.
 */
// A signed-in student's suggestions don't borrow another account's course or topic.
const KEY = 'study-forge-add-place' + (getActiveAccount() ? `:${CURRENT_DB}` : '');
const id = (value: unknown) => typeof value === 'string' && value.length <= 180 ? value : null;

export function rememberPlace(place: Place) {
  try {
    localStorage.setItem(KEY, JSON.stringify(place));
  } catch {
    // Remembering is a convenience, never a requirement.
  }
}

export function lastPlace(): Place | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Place>;
    return { courseId: id(parsed.courseId), topicId: id(parsed.topicId) };
  } catch {
    return null;
  }
}
