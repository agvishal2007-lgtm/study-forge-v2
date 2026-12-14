import { getActiveAccount } from './account';
import { DEFAULT_PACK, PACK_CHOICES } from './leaveRules';

/** "Time to leave" reminders, on unless turned off. Kept on this device, per account. */
export interface LeaveChoice { on: boolean; pack: number }
const keyFor = () => `study-forge-leave-reminder:${getActiveAccount()?.uid ?? 'guest'}`;
const doneKey = 'study-forge-leave-done';
const read = (key: string): unknown => { try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } };

export function getLeaveChoice(): LeaveChoice {
  const saved = read(keyFor()) as Partial<LeaveChoice> | null;
  return { on: saved?.on !== false, pack: PACK_CHOICES.includes(Number(saved?.pack ?? NaN)) ? Number(saved!.pack) : DEFAULT_PACK };
}
export function saveLeaveChoice(choice: LeaveChoice) {
  try { localStorage.setItem(keyFor(), JSON.stringify(choice)); } catch { /* It stays on the usual choice. */ }
}
/** Reminders already answered today, so "Got it" lasts through a reload. */
export function leaveDone(date: string): string[] {
  const saved = read(doneKey) as { date?: string; keys?: unknown } | null;
  return saved?.date === date && Array.isArray(saved.keys) ? saved.keys.filter((key): key is string => typeof key === 'string') : [];
}
export function markLeaveDone(date: string, key: string) {
  try { localStorage.setItem(doneKey, JSON.stringify({ date, keys: [...leaveDone(date), key] })); } catch { /* It may show once more. */ }
}
