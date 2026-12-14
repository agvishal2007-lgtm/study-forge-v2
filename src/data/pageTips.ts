/*
 * What the short tour leaves out is said once, the first time each page opens. Only for someone
 * who started on the welcome page: a student who already knows Study Forge never sees these.
 */
const ON = 'study-forge-page-tips';
const read = (): string[] | null => { try { const saved = JSON.parse(localStorage.getItem(ON) ?? 'null') as unknown; return Array.isArray(saved) ? saved as string[] : null; } catch { return null; } };
export function turnOnPageTips() { try { if (!read()) localStorage.setItem(ON, '[]'); } catch { /* No tips, then. */ } }
export const tipWaiting = (id: string): boolean => { const seen = read(); return Boolean(seen && !seen.includes(id)); };
export function markTipSeen(id: string) { const seen = read(); if (seen && !seen.includes(id)) try { localStorage.setItem(ON, JSON.stringify([...seen, id])); } catch { /* It may show once more. */ } }
