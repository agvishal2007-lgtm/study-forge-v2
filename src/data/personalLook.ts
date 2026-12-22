/**
 * Each person's own look on a shared computer.
 *
 * The look (light or dark, accent, background, reading settings), the greeting name, the focus
 * sound mix and how work is ranked live in this browser's storage, which every account on this
 * computer shares. Without this, signing out left the last student's red-and-black look and their
 * name on Today for whoever used the computer next.
 *
 * So when someone signs in or out, their choices are put away under their own name and the next
 * person's are put back. Nobody signed in always starts from the plain default look, unless
 * someone using it signed out chose a look while signed out. A student signing in for the first
 * time on this computer keeps the look they had been using, so choosing colors before making an
 * account is never lost.
 */

const STASH_PREFIX = 'study-forge-personal-';
const GUEST = 'guest';

const EXACT = new Set([
  'study-forge-theme', 'study-forge-theme-override', 'study-forge-theme-place', 'study-forge-theme-sun',
  'study-forge-date-order', 'study-forge-clock',
  'study-forge-today-greeting-name', 'study-forge-focus-mix', 'study-forge-work-days-v1',
  'study-forge-today-shortcuts', 'study-forge-start-page', 'study-forge-reading-font', 'study-forge-interface-contrast',
  'study-forge-canvas-tone', 'study-forge-accent', 'study-forge-workspace-view', 'study-forge-heading-alignment',
  'study-forge-button-alignment', 'study-forge-reading-spacing', 'study-forge-reading-width', 'study-forge-text',
  'study-forge-motion', 'study-forge-density', 'study-forge-link-look', 'study-forge-completed', 'study-forge-grouping', 'study-forge-auto-work',
  'study-forge-card-order', 'study-forge-card-side', 'study-forge-practice-order', 'study-forge-explanations',
  'study-forge-note-start', 'study-forge-auto-transcript', 'study-forge-live-transcript',
]);

/** Whether a storage key holds one person's own choice rather than something about the device. */
export const isPersonalKey = (key: string) => EXACT.has(key) || key.startsWith('study-forge-priority-');

const stashName = (uid: string | null) => STASH_PREFIX + (uid ?? GUEST);

function currentChoices(): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && isPersonalKey(key)) out[key] = localStorage.getItem(key) ?? '';
  }
  return out;
}

/**
 * Puts away the choices of whoever is leaving and brings back those of whoever is arriving.
 * Called just before the page reloads as the other person.
 */
export function handOverLook(from: string | null, to: string | null): void {
  if (from === to) return;
  try {
    const leaving = currentChoices();
    localStorage.setItem(stashName(from), JSON.stringify(leaving));
    const saved = localStorage.getItem(stashName(to));
    // A student's first sign-in on this computer keeps what they were already using.
    if (saved === null && from === null && to !== null) return;
    const arriving = saved ? JSON.parse(saved) as Record<string, unknown> : {};
    for (const key of Object.keys(leaving)) localStorage.removeItem(key);
    for (const [key, value] of Object.entries(arriving)) {
      if (isPersonalKey(key) && typeof value === 'string') localStorage.setItem(key, value);
    }
  } catch { /* storage unavailable: nothing to hand over */ }
}

/**
 * For computers used before this existed: someone signed out there was left with the last
 * student's look. The first time Study Forge opens signed out on a computer where an account has
 * been used, that look is cleared once. Returns whether anything changed, so the page can reload
 * into the plain look.
 */
export function settleLeftoverLook(signedIn: boolean): boolean {
  try {
    if (signedIn || localStorage.getItem(stashName(null)) !== null) return false;
    const known = JSON.parse(localStorage.getItem('study-forge-known-accounts') ?? '[]');
    localStorage.setItem(stashName(null), '{}');
    if (!Array.isArray(known) || known.length === 0) return false;
    const leftover = Object.keys(currentChoices());
    for (const key of leftover) localStorage.removeItem(key);
    return leftover.length > 0;
  } catch {
    return false;
  }
}

/** Forgets a deleted account's saved look, so nothing of that account is left on this computer. */
export function forgetLook(uid: string): void {
  try { localStorage.removeItem(stashName(uid)); } catch { /* nothing kept */ }
}

// Who they are and what they listen to isn't the look, so these don't count as having chosen one.
const NOT_LOOK = new Set(['study-forge-today-greeting-name', 'study-forge-focus-mix', 'study-forge-work-days-v1']);

/** Whether any look has been chosen in this browser for whoever is using it now. */
export function hasLookHere(): boolean {
  try { return Object.keys(currentChoices()).some((key) => EXACT.has(key) && !NOT_LOOK.has(key)); } catch { return true; }
}
