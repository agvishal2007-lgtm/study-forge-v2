import { useSyncExternalStore } from 'react';

/**
 * How Study Forge reads for this student: text size, motion and spacing. Remembered in this
 * browser and applied before the page shows (index.html does the first pass), so nobody is asked
 * twice and nothing jumps on load.
 */
export type TextSize = 'standard' | 'large' | 'larger';
export type Motion = 'device' | 'reduce';
export type Accent = 'teal' | 'purple' | 'violet' | 'lime' | 'blue' | 'cobalt' | 'red' | 'rose' | 'amber';
export type CanvasTone = 'classic' | 'neutral' | 'navy' | 'pine' | 'warm' | 'lavender';
export type InterfaceContrast = 'standard' | 'strong';
export type ReadingFont = 'modern' | 'serif' | 'system';
export type StartPage = 'today' | 'planner' | 'study' | 'library' | 'courses';
export type TodayShortcuts = 'everyday' | 'planning' | 'study' | 'hidden';

export const START_PATHS: Record<StartPage, string> = {
  today: '/', planner: '/planner', study: '/study', library: '/library', courses: '/courses',
};

export type Alignment = 'left' | 'center' | 'right';
export type ReadingSpacing = 'standard' | 'roomy' | 'double';
export type ReadingWidth = 'focused' | 'full';
export type Density = 'comfortable' | 'compact';
/** Whether links carry a line under them. Off unless the student asks for it. */
export type LinkLook = 'plain' | 'underlined';
/**
 * How a task that's been ticked off looks. Three choices and no more: it stays readable (the
 * default), it stays but is crossed out, or it leaves the active list. Whichever is chosen, the
 * task itself is untouched and still sits in Done, so nothing is ever lost by a display choice.
 */
export type CompletedLook = 'visible' | 'struck' | 'hidden';
/** Whether the checklist gathers tasks by when they're due or by the student's own sections. */
export type Grouping = 'due' | 'section';
/** Whether work found in a connected calendar becomes a task by itself. */
export type AutoWork = 'on' | 'off';
export type WorkspaceView = 'full' | 'simple';

/*
 * Per-feature choices for the study tools. Each one of these changes what actually happens — the
 * order cards come in, when an explanation appears, which way a note opens. A setting that only
 * looked like a setting would be worse than not offering it.
 */
/** Whether cards and questions come in the order they were made, or shuffled. */
export type ItemOrder = 'created' | 'shuffled';
/** Which side of a flashcard is shown first. */
export type CardSide = 'front' | 'back';
/** Whether a practice explanation appears as you go, or all at the end. */
export type Explanations = 'each' | 'end';
/** Whether a note opens ready to write, or showing how it will read. */
export type NoteOpen = 'write' | 'preview';
/** Whether a transcript is made as soon as a recording is stopped. */
export type AutoTranscript = 'on' | 'off';
/**
 * Whether the words appear on screen while a lecture is being recorded.
 *
 * This lived in the browser on its own for a while, next to the automatic-transcript switch that
 * followed the student everywhere. Same kind of choice, so it follows them too.
 */
export type LiveTranscript = 'on' | 'off';
/*
 * There is deliberately no study-session length here. The spec asked for one, but Study Forge has
 * no timed study session to apply it to — Study is guided lessons, and Cram Mode only estimates
 * from how much there is to do. A setting with nothing behind it is worse than an absent one, so
 * this waits until there is a timed session to set the length of.
 */

export interface DisplayPrefs {
  accent: Accent;
  canvasTone: CanvasTone;
  contrast: InterfaceContrast;
  readingFont: ReadingFont;
  startPage: StartPage;
  todayShortcuts: TodayShortcuts;
  workspaceView: WorkspaceView;
  headingAlignment: Alignment;
  buttonAlignment: Alignment;
  readingSpacing: ReadingSpacing;
  readingWidth: ReadingWidth;
  text: TextSize;
  motion: Motion;
  density: Density;
  linkLook: LinkLook;
  completed: CompletedLook;
  grouping: Grouping;
  autoWork: AutoWork;
  cardOrder: ItemOrder;
  cardSide: CardSide;
  practiceOrder: ItemOrder;
  explanations: Explanations;
  noteStart: NoteOpen;
  autoTranscript: AutoTranscript;
  liveTranscript: LiveTranscript;
}

const KEYS = {
  todayShortcuts: 'study-forge-today-shortcuts',
  startPage: 'study-forge-start-page',
  readingFont: 'study-forge-reading-font',
  contrast: 'study-forge-interface-contrast',
  canvasTone: 'study-forge-canvas-tone',
  accent: 'study-forge-accent',
  workspaceView: 'study-forge-workspace-view',
  headingAlignment: 'study-forge-heading-alignment',
  buttonAlignment: 'study-forge-button-alignment',
  readingSpacing: 'study-forge-reading-spacing',
  readingWidth: 'study-forge-reading-width',
  text: 'study-forge-text', motion: 'study-forge-motion', density: 'study-forge-density', linkLook: 'study-forge-link-look',
  completed: 'study-forge-completed', grouping: 'study-forge-grouping', autoWork: 'study-forge-auto-work',
  cardOrder: 'study-forge-card-order', cardSide: 'study-forge-card-side',
  practiceOrder: 'study-forge-practice-order', explanations: 'study-forge-explanations',
  noteStart: 'study-forge-note-start', autoTranscript: 'study-forge-auto-transcript',
  liveTranscript: 'study-forge-live-transcript',
} as const;
const DEFAULTS: DisplayPrefs = {
  todayShortcuts: 'everyday',
  startPage: 'today',
  readingFont: 'modern',
  contrast: 'standard',
  canvasTone: 'classic',
  accent: 'teal',
  workspaceView: 'full',
  headingAlignment: 'center', buttonAlignment: 'center', readingSpacing: 'standard', readingWidth: 'full',
  text: 'standard', motion: 'device', density: 'comfortable', linkLook: 'plain', completed: 'visible', grouping: 'due',
  autoWork: 'on',
  // Defaults chosen to be what the app already did, so nobody's habits change by an upgrade.
  cardOrder: 'created', cardSide: 'front', practiceOrder: 'created', explanations: 'each',
  noteStart: 'write',
  // Off, because making a transcript is slow on a phone and runs the speech model on the device.
  autoTranscript: 'off',
  // On, which is what the Record screen already did before this was a saved preference.
  liveTranscript: 'on',
};
const ALLOWED = {
  todayShortcuts: ['everyday', 'planning', 'study', 'hidden'],
  startPage: ['today', 'planner', 'study', 'library', 'courses'],
  readingFont: ['modern', 'serif', 'system'],
  contrast: ['standard', 'strong'],
  canvasTone: ['classic', 'neutral', 'navy', 'pine', 'warm', 'lavender'],
  accent: ['teal', 'purple', 'violet', 'lime', 'blue', 'cobalt', 'red', 'rose', 'amber'],
  workspaceView: ['full', 'simple'],
  headingAlignment: ['left', 'center', 'right'],
  buttonAlignment: ['left', 'center', 'right'],
  readingSpacing: ['standard', 'roomy', 'double'],
  readingWidth: ['focused', 'full'],
  text: ['standard', 'large', 'larger'],
  motion: ['device', 'reduce'],
  density: ['comfortable', 'compact'],
  linkLook: ['plain', 'underlined'],
  completed: ['visible', 'struck', 'hidden'],
  grouping: ['due', 'section'],
  autoWork: ['on', 'off'],
  cardOrder: ['created', 'shuffled'],
  cardSide: ['front', 'back'],
  practiceOrder: ['created', 'shuffled'],
  explanations: ['each', 'end'],
  noteStart: ['write', 'preview'],
  autoTranscript: ['on', 'off'],
  liveTranscript: ['on', 'off'],
} as const;

const listeners = new Set<() => void>();

function read(): DisplayPrefs {
  const pick = <K extends keyof DisplayPrefs>(key: K): DisplayPrefs[K] => {
    try {
      const saved = localStorage.getItem(KEYS[key]);
      return (ALLOWED[key] as readonly string[]).includes(saved ?? '') ? saved as DisplayPrefs[K] : DEFAULTS[key];
    } catch {
      return DEFAULTS[key];
    }
  };
  return {
    accent: pick('accent'),
    canvasTone: pick('canvasTone'),
    contrast: pick('contrast'),
    readingFont: pick('readingFont'),
    startPage: pick('startPage'),
    todayShortcuts: pick('todayShortcuts'),
    workspaceView: pick('workspaceView'),
    headingAlignment: pick('headingAlignment'), buttonAlignment: pick('buttonAlignment'),
    readingSpacing: pick('readingSpacing'), readingWidth: pick('readingWidth'),
    text: pick('text'), motion: pick('motion'), density: pick('density'), linkLook: pick('linkLook'), completed: pick('completed'),
    grouping: pick('grouping'), autoWork: pick('autoWork'), cardOrder: pick('cardOrder'),
    cardSide: pick('cardSide'), practiceOrder: pick('practiceOrder'), explanations: pick('explanations'),
    noteStart: pick('noteStart'), autoTranscript: pick('autoTranscript'),
    liveTranscript: pick('liveTranscript'),
  };
}

let current: DisplayPrefs = typeof window === 'undefined' ? DEFAULTS : read();

export function applyDisplayPrefs(prefs: DisplayPrefs = current) {
  const root = document.documentElement.dataset;
  root.headingAlignment = prefs.headingAlignment;
  root.buttonAlignment = prefs.buttonAlignment;
  root.readingSpacing = prefs.readingSpacing;
  root.readingWidth = prefs.readingWidth;
  root.accent = prefs.accent;
  root.canvasTone = prefs.canvasTone;
  root.contrast = prefs.contrast;
  root.readingFont = prefs.readingFont;
  root.text = prefs.text;
  root.motion = prefs.motion;
  root.density = prefs.density;
  root.linkLook = prefs.linkLook;
  root.completed = prefs.completed;
}

function saveDisplayChanges(changes: Partial<DisplayPrefs>) {
  const next = { ...current };
  for (const [key, value] of Object.entries(changes) as [keyof DisplayPrefs, DisplayPrefs[keyof DisplayPrefs]][]) {
    if (!(ALLOWED[key] as readonly string[]).includes(value)) continue;
    try {
      localStorage.setItem(KEYS[key], value);
    } catch {
      // A private window keeps the change until the page closes.
    }
    Object.assign(next, { [key]: value });
  }
  current = next;
  applyDisplayPrefs();
  listeners.forEach((listener) => listener());
  window.dispatchEvent(new CustomEvent('study-forge-setting-changed', { detail: 'appearance' }));
}

export function setDisplayPref<K extends keyof DisplayPrefs>(key: K, value: DisplayPrefs[K]) {
  if (!(ALLOWED[key] as readonly string[]).includes(value)) return;
  saveDisplayChanges({ [key]: value });
}

export function setDisplayColors(accent: Accent, canvasTone: CanvasTone) {
  saveDisplayChanges({ accent, canvasTone });
}

export function resetDisplayColors() {
  saveDisplayChanges({ accent: DEFAULTS.accent, canvasTone: DEFAULTS.canvasTone, contrast: DEFAULTS.contrast });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

// An Appearance change in another tab updates this layout without remounting its forms.
if (typeof window !== 'undefined') window.addEventListener('storage', (event) => {
  if (event.key !== KEYS.workspaceView) return;
  const workspaceView = event.newValue === 'simple' ? 'simple' : 'full';
  if (current.workspaceView === workspaceView) return;
  current = { ...current, workspaceView };
  applyDisplayPrefs();
  listeners.forEach(listener => listener());
});

export const useDisplayPrefs = () => useSyncExternalStore(subscribe, () => current);

export const getDisplayPrefs = (): DisplayPrefs => current;
