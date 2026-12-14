import { BackendError, type AccountBackend, type AccountUser, type SignInWay, type WaitingConnection } from './accountBackend';

/** Only included in the test build. It talks to tests/fakeAccountServer.cjs in place of Firebase. */
const STORED = 'test-signed-in-user';
const SERVER = (window as unknown as { __testServer?: string }).__testServer ?? 'http://localhost:4199';

async function call<T>(path: string, body: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${SERVER}${path}`, { method: 'POST', body: JSON.stringify(body) });
  } catch {
    throw new BackendError('offline', 'Study Forge can\'t reach the internet.');
  }
  if (response.status === 429) throw new BackendError('quota', 'The daily limit for saving online has been reached.');
  if (response.status === 403) throw new BackendError('denied', 'Saving online was refused.');
  if (!response.ok) throw new BackendError('other', `Server said ${response.status}`);
  return response.json();
}

async function authCall(path: string, body: unknown): Promise<AccountUser> {
  let response: Response;
  try {
    response = await fetch(`${SERVER}${path}`, { method: 'POST', body: JSON.stringify(body) });
  } catch {
    throw Object.assign(new Error('offline'), { code: 'auth/network-request-failed' });
  }
  const answer = await response.json();
  if (!response.ok) throw Object.assign(new Error(answer.code), { code: answer.code });
  return answer;
}

const storedUser = (): (AccountUser & { password?: boolean; ways?: SignInWay[] }) | null => JSON.parse(localStorage.getItem(STORED) ?? 'null');
const testWindow = window as unknown as { __testSignIn?: AccountUser | string; __testSignInEmail?: string; __testLink?: string };
/** The fake keeps each account's ways in on the stored user, which is all the tests need. */
const waysNow = (): SignInWay[] => { const user = storedUser(); return user ? user.ways ?? [user.password ? 'password' : 'google'] : []; };
const saveWays = (ways: SignInWay[]) => { const user = storedUser(); if (user) localStorage.setItem(STORED, JSON.stringify({ ...user, ways })); return ways; };
let waiting: WaitingConnection | null = null;
const connectWaiting = (email: string) => {
  if (waiting && waiting.email.toLowerCase() === email.toLowerCase()) saveWays([...new Set([...waysNow(), waiting.provider])]);
  waiting = null;
};

export const backend: AccountBackend = {
  providers: ['google', 'microsoft', 'yahoo'],
  async signUpWithEmail(email, password) {
    const user = await authCall('/signUp', { email, password });
    localStorage.setItem(STORED, JSON.stringify({ ...user, password: true }));
    return user;
  },
  async signInWithEmail(email, password) {
    const user = await authCall('/signIn', { email, password });
    localStorage.setItem(STORED, JSON.stringify({ ...user, password: true }));
    connectWaiting(email);
    return user;
  },
  async sendPasswordReset(email) {
    await authCall('/reset', { email });
  },
  async needsEmailConfirmation() {
    const user = storedUser();
    if (!user?.password) return false;
    const answer = await authCall('/confirmed', { email: user.email }) as unknown as { confirmed: boolean };
    return !answer.confirmed;
  },
  async sendEmailConfirmation() {
    await authCall('/sendConfirmation', { email: storedUser()?.email });
  },
  watchUser(listener) {
    const stored = localStorage.getItem(STORED);
    setTimeout(() => listener(stored ? JSON.parse(stored) : null), 0);
  },
  async signIn(provider = 'google') {
    const user = testWindow.__testSignIn;
    if (typeof user === 'string' && user.includes('account-exists-with-different-credential') && testWindow.__testSignInEmail) {
      waiting = { email: testWindow.__testSignInEmail, provider };
    }
    if (typeof user === 'string' || !user) throw Object.assign(new Error('closed'), { code: user ?? 'auth/popup-closed-by-user' });
    localStorage.setItem(STORED, JSON.stringify(user));
    return user;
  },
  async signOut() {
    localStorage.removeItem(STORED);
  },
  async signInWays() { return waysNow(); },
  async signedInWith() { const user = storedUser(); return user ? (user.password ? 'password' : 'google') : null; },
  async addSignInWay(provider) {
    if (testWindow.__testLink) throw Object.assign(new Error('refused'), { code: testWindow.__testLink });
    return saveWays([...new Set([...waysNow(), provider])]);
  },
  async addPassword(password) {
    if (password.length < 8) throw Object.assign(new Error('weak'), { code: 'auth/weak-password' });
    return saveWays([...new Set([...waysNow(), 'password' as const])]);
  },
  async removeSignInWay(way) {
    const ways = waysNow();
    if (ways.length <= 1) throw Object.assign(new Error('Last way in.'), { code: 'study-forge/last-sign-in-way' });
    return saveWays(ways.filter((entry) => entry !== way));
  },
  async confirmIdentity() {
    if ((window as unknown as { __testStaleSignIn?: boolean }).__testStaleSignIn) throw Object.assign(new Error('stale'), { code: 'auth/requires-recent-login' });
  },
  async deleteAccount() {
    // Kept in storage, since signing out reloads the page; tests read it to see what was deleted.
    const deleted = JSON.parse(localStorage.getItem('test-deleted-accounts') ?? '[]') as string[];
    localStorage.setItem('test-deleted-accounts', JSON.stringify([...deleted, storedUser()?.email ?? '']));
    localStorage.removeItem(STORED);
  },
  waitingConnection: () => waiting,
  forgetWaitingConnection() { waiting = null; },
  pull: (uid, since) => call('/pull', { uid, since }),
  push: (uid, items) => call('/push', { uid, items }),
  watchChanges(uid, since, onChange) {
    let latest = since;
    const timer = setInterval(async () => {
      try {
        const { cursor } = await call('/pull', { uid, since: latest }) as { cursor: number };
        if (cursor > latest) { latest = cursor; onChange(); }
      } catch {
        // Offline: the next tick tries again.
      }
    }, 2000);
    return () => clearInterval(timer);
  },
  async deleteAll(uid) {
    await call('/deleteAll', { uid });
  },
};
