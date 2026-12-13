import { getActiveAccount } from './account.ts';

/*
 * What a student has typed into a planner item but not saved. Leaving the form any way at all,
 * including the browser's Back, keeps it here, and opening the same form again puts it back.
 * It lives only in this tab, and only for the account that typed it.
 */
export interface PlannerDraft {
  title: string; courseId: string; type: string; dueDate: string; dueTime: string; status: string; priority: string;
  estimate: string; points: string; earned: string; categoryId: string; details: string; googleWork: string;
  section: string; goalTarget: string; goalUnit: string; goalDone: string;
}

const FIELDS: (keyof PlannerDraft)[] = ['title', 'courseId', 'type', 'dueDate', 'dueTime', 'status', 'priority', 'estimate',
  'points', 'earned', 'categoryId', 'details', 'googleWork', 'section', 'goalTarget', 'goalUnit', 'goalDone'];
const PREFIX = 'study-forge-planner-draft:';
const prefixNow = () => `${PREFIX}${getActiveAccount()?.uid ?? ''}:`;

/** Null when there's nothing kept, or when what's there can't be read. */
export function readPlannerDraft(form: string): PlannerDraft | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(prefixNow() + form) ?? 'null') as PlannerDraft | null;
    return value && FIELDS.every((field) => typeof value[field] === 'string') ? value : null;
  } catch { return null; }
}

export function keepPlannerDraft(form: string, draft: PlannerDraft): void {
  // Storage that's full or turned off only means the draft isn't kept; typing carries on.
  try { sessionStorage.setItem(prefixNow() + form, JSON.stringify(draft)); } catch { /* not kept */ }
}

export function dropPlannerDraft(form: string): void {
  try { sessionStorage.removeItem(prefixNow() + form); } catch { /* nothing kept */ }
}

/** Another unfinished new item, opened from a different Add button than this one. */
export function otherNewDraft(form: string): { to: string; title: string } | null {
  try {
    const prefix = `${prefixNow()}new`;
    for (let index = 0; index < sessionStorage.length; index++) {
      const key = sessionStorage.key(index) ?? '';
      const other = key.slice(prefixNow().length);
      if (!key.startsWith(prefix) || other === form) continue;
      const draft = readPlannerDraft(other);
      if (draft) return { to: `/planner/${other}`, title: draft.title.trim() };
    }
  } catch { /* nothing kept */ }
  return null;
}
