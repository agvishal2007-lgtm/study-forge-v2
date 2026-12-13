/** Tracks whether this device has the site saved for offline use, whether it's online, and any waiting update. */
export interface OfflineState {
  supported: boolean;
  /** Whether new versions can be looked for. True on the real site even where offline use isn't possible. */
  checksUpdates: boolean;
  ready: boolean;
  online: boolean;
  updateWaiting: boolean;
  canInstall: boolean;
  installed: boolean;
}

interface InstallPrompt extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
}

const PUBLISHED = import.meta.env.PROD && import.meta.env.VITE_ACCOUNT_BACKEND !== 'test';
const REGISTERS = PUBLISHED && 'serviceWorker' in navigator;
const isInstalled = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

let state: OfflineState = { supported: REGISTERS, checksUpdates: PUBLISHED, ready: false, online: navigator.onLine, updateWaiting: false, canInstall: false, installed: isInstalled() };
const listeners = new Set<() => void>();
let waiting: ServiceWorker | null = null;
let installPrompt: InstallPrompt | null = null;
let chosenRefresh = false;
let current: ServiceWorkerRegistration | null = null;
const UPDATE_CHECK_MS = 30 * 60_000;
/** True where the browser won't run the offline worker (private windows, some in-app browsers). */
let withoutWorker = false;

function set(patch: Partial<OfflineState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

export const getOfflineState = () => state;
export function subscribeOffline(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const mainScript = (html: Document) => html.querySelector('script[type="module"][src]')?.getAttribute('src')?.split('/').pop();

/**
 * Compares this page with the one published now. Every version's main file has its own name, so a
 * different name means a newer version. Fetching it fresh also replaces the browser's kept copy,
 * which could otherwise be up to ten minutes old when the page reloads.
 */
async function comparePublished(): Promise<'ready' | 'current' | 'failed'> {
  try {
    const response = await fetch('./', { cache: 'reload' });
    if (!response.ok) return 'failed';
    const published = mainScript(new DOMParser().parseFromString(await response.text(), 'text/html'));
    const running = mainScript(document);
    if (!published || !running) return 'failed';
    if (published === running) return 'current';
    set({ updateWaiting: true });
    return 'ready';
  } catch {
    return 'failed';
  }
}

/** Looks now, whenever the student comes back to the page, and every half hour while it's open. */
function keepChecking(check: () => void) {
  window.addEventListener('focus', check);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  setInterval(check, UPDATE_CHECK_MS);
}

function checkWithoutWorker() {
  withoutWorker = true;
  set({ supported: false });
  let last = 0;
  const check = () => {
    if (state.updateWaiting || Date.now() - last < 60_000) return;
    last = Date.now();
    void comparePublished();
  };
  check();
  keepChecking(check);
}

export function startOffline() {
  window.addEventListener('online', () => set({ online: true }));
  window.addEventListener('offline', () => set({ online: false }));
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event as InstallPrompt;
    set({ canInstall: true });
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    set({ canInstall: false, installed: true });
  });
  if (!REGISTERS) {
    if (PUBLISHED) checkWithoutWorker();
    return;
  }

  const offerUpdate = (worker: ServiceWorker) => {
    waiting = worker;
    set({ updateWaiting: true });
  };
  // Only the tab that chose to refresh reloads, so another tab's recording or draft isn't interrupted.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (chosenRefresh) window.location.reload();
  });
  void navigator.serviceWorker.ready.then(() => set({ ready: true }));
  navigator.serviceWorker.register('./sw.js').then((registration) => {
    current = registration;
    const follow = (worker: ServiceWorker | null) => worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(worker);
    });
    if (registration.waiting && navigator.serviceWorker.controller) offerUpdate(registration.waiting);
    // A page opened or refreshed in the middle of a download was never told about it, because the
    // announcement had already gone by, so a version already on its way is followed too.
    follow(registration.installing);
    registration.addEventListener('updatefound', () => follow(registration.installing));
    // A site left open for days still hears about new versions, and so does an installed app that
    // is brought back rather than opened again.
    keepChecking(() => { void registration.update().catch(() => undefined); });
  }).catch(checkWithoutWorker);
}

/** Looks for a new version now, and waits for it to finish downloading if there is one. */
export async function checkForUpdate(): Promise<'ready' | 'current' | 'failed'> {
  if (withoutWorker) return comparePublished();
  if (!current) return 'failed';
  try {
    await current.update();
    const worker = current.installing;
    if (worker) {
      await new Promise<void>((resolve) => {
        const settled = () => { if (worker.state !== 'installing') resolve(); };
        worker.addEventListener('statechange', settled);
        settled();
      });
      if (worker.state === 'redundant') return 'failed';
    }
    if (current.waiting) {
      waiting = current.waiting;
      set({ updateWaiting: true });
      return 'ready';
    }
    return 'current';
  } catch {
    return 'failed';
  }
}

export function useNewVersion() {
  if (withoutWorker) { window.location.reload(); return; }
  if (!waiting) return;
  chosenRefresh = true;
  waiting.postMessage('use-new-version');
}

export async function installApp() {
  if (!installPrompt) return;
  await installPrompt.prompt();
  const { outcome } = await installPrompt.userChoice;
  if (outcome === 'accepted') {
    installPrompt = null;
    set({ canInstall: false });
  }
}
