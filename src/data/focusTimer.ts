import { getDb, notifyChanged } from './db';
import { localNow } from './plannerRules';

const KEY = 'focusTimer';
const COMPLETED = 'focus-session:';

export interface FocusTimer {
  id: string;
  phase: 'focus' | 'break';
  endsAt: number | null;
  remainingMs: number;
  focusMinutes: number;
  breakMinutes: number;
  goal: string;
}

export interface FocusSession {
  date: string;
  minutes: number;
  goal: string;
  at: number;
}

export const focusRemaining = (timer: FocusTimer, now: number) => Math.max(0, timer.endsAt === null ? timer.remainingMs : timer.endsAt - now);
export const getFocusTimer = async () => (await (await getDb()).get('meta', KEY)) as FocusTimer | undefined;
export async function listFocusSessions(): Promise<FocusSession[]> {
  const records = await (await getDb()).getAll('studyState', IDBKeyRange.bound(COMPLETED, `${COMPLETED}\uffff`));
  return records.map((record) => record.value as FocusSession).sort((a, b) => b.at - a.at);
}

export async function startFocus(focusMinutes: number, breakMinutes: number, goal: string) {
  if (![focusMinutes, breakMinutes].every((value) => Number.isInteger(value) && value >= 1 && value <= 120)) {
    throw new Error('Use a whole number of minutes from 1 to 120.');
  }
  const tx = (await getDb()).transaction('meta', 'readwrite');
  if (await tx.store.getKey(KEY)) { await tx.done; throw new Error('A timer is already open.'); }
  const remainingMs = focusMinutes * 60_000;
  await tx.store.add({ id: crypto.randomUUID(), phase: 'focus', endsAt: Date.now() + remainingMs, remainingMs, focusMinutes, breakMinutes, goal: goal.trim() } satisfies FocusTimer, KEY);
  await tx.done;
  notifyChanged();
}

export async function changeFocus(expected: FocusTimer, action: 'pause' | 'resume' | 'reset' | 'complete') {
  const tx = (await getDb()).transaction(['meta', 'studyState'], 'readwrite');
  const meta = tx.objectStore('meta');
  const timer = await meta.get(KEY) as FocusTimer | undefined;
  const now = Date.now();
  if (!timer || timer.id !== expected.id || timer.phase !== expected.phase || timer.endsAt !== expected.endsAt) {
    await tx.done;
    throw new Error('The timer changed. Check its current state and try again.');
  }
  const remainingMs = focusRemaining(timer, now);
  if (action === 'reset' || (action === 'complete' && timer.phase === 'break' && remainingMs === 0)) {
    await meta.delete(KEY);
  } else if (action === 'pause' && timer.endsAt !== null && remainingMs > 0) {
    await meta.put({ ...timer, remainingMs, endsAt: null }, KEY);
  } else if (action === 'resume' && timer.endsAt === null && remainingMs > 0) {
    await meta.put({ ...timer, endsAt: now + remainingMs }, KEY);
  } else if (action === 'complete' && remainingMs === 0 && timer.phase === 'focus') {
    const id = COMPLETED + timer.id;
    // The student confirms the elapsed focus was study. The record credits the day it finished.
    const finished = timer.endsAt ?? now;
    await tx.objectStore('studyState').add({
      id, updatedAt: now, value: { date: localNow(new Date(finished)).date, minutes: timer.focusMinutes, goal: timer.goal, at: finished } satisfies FocusSession,
    });
    await meta.put({ ...timer, phase: 'break', endsAt: now + timer.breakMinutes * 60_000, remainingMs: timer.breakMinutes * 60_000 }, KEY);
  } else {
    await tx.done;
    throw new Error('Check the current timer before making that change.');
  }
  await tx.done;
  notifyChanged();
}
