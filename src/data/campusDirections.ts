import { useSyncExternalStore } from 'react';
import { getActiveAccount } from './account';
import { buildingOf, directionsTo } from './studyPlanRules';

/**
 * "I'm new here": directions from where the student is to a class. Off until they ask for it, and
 * nothing goes to Google until they tap a link. Google Maps works out where they are by itself.
 */
export interface Campus { on: boolean; school: string }
const OFF: Campus = { on: false, school: '' };
const keyFor = () => `study-forge-campus:${getActiveAccount()?.uid ?? 'guest'}`;
const listeners = new Set<() => void>();
let seen: { raw: string | null; value: Campus } = { raw: null, value: OFF };

function current(): Campus {
  let raw: string | null = null;
  try { raw = localStorage.getItem(keyFor()); } catch { /* private window */ }
  if (raw !== seen.raw) {
    let value = OFF;
    try {
      const saved = JSON.parse(raw ?? 'null') as Partial<Campus> | null;
      if (saved) value = { on: saved.on === true, school: typeof saved.school === 'string' ? saved.school.slice(0, 120) : '' };
    } catch { /* an unreadable record means off */ }
    seen = { raw, value };
  }
  return seen.value;
}
export function saveCampus(value: Campus) {
  try { localStorage.setItem(keyFor(), JSON.stringify(value)); } catch { /* It lasts until the page closes. */ }
  listeners.forEach((listener) => listener());
}
export function useCampus(): Campus {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, current, () => OFF);
}
/** The Google Maps address for a place, or null when directions are off or it isn't a real place.
 * It waits for the student's college, so a common building name can't open another campus. */
export const campusDirections = (campus: Campus, place: string): string | null =>
  campus.on && campus.school.trim() && buildingOf(place) ? directionsTo(place, campus.school) : null;
