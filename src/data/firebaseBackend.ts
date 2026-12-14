import type { FirebaseApp } from 'firebase/app';
import type { Auth, AuthCredential, User } from 'firebase/auth';
import {
  collection, doc, getDocs, limit, orderBy, query, runTransaction, serverTimestamp, startAfter, Timestamp, where, writeBatch,
  type Firestore,
} from 'firebase/firestore/lite';
import {
  createUserWithEmailAndPassword, EmailAuthProvider, GoogleAuthProvider, linkWithCredential, linkWithPopup, OAuthProvider,
  deleteUser, onAuthStateChanged, reauthenticateWithPopup, reload, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword,
  signInWithPopup, signOut, unlink,
} from 'firebase/auth';
import {
  BackendError, itemKey, type AccountBackend, type AccountUser, type LoginProvider, type PullResult, type PushItem, type RemoteItem,
  type SignInWay, type WaitingConnection,
} from './accountBackend.ts';

const PAGE = 300;
/** Server times can land slightly out of order, so each check looks back a little. */
const OVERLAP_MS = 10_000;

function translate(error: unknown): BackendError {
  const code = String((error as { code?: string }).code ?? '');
  if (code.includes('resource-exhausted')) return new BackendError('quota', 'The daily limit for saving online has been reached.');
  if (code.includes('permission-denied') || code.includes('unauthenticated')) return new BackendError('denied', 'Saving online was refused.');
  if (code.includes('unavailable') || code.includes('network') || code.includes('deadline-exceeded')) return new BackendError('offline', 'Study Forge can\'t reach the internet.');
  return new BackendError('other', (error as Error).message);
}

const docId = (item: { collection: string; id: string }) => encodeURIComponent(itemKey(item.collection, item.id));

function providerFor(provider: LoginProvider) {
  if (provider === 'yahoo') {
    // Only the two permissions set up in Yahoo's developer console (email and profile).
    const yahoo = new OAuthProvider('yahoo.com');
    yahoo.addScope('email');
    yahoo.addScope('profile');
    yahoo.setCustomParameters({ prompt: 'login' });
    return yahoo;
  }
  if (provider === 'microsoft') {
    const microsoft = new OAuthProvider('microsoft.com');
    microsoft.setCustomParameters({ prompt: 'select_account' });
    return microsoft;
  }
  const google = new GoogleAuthProvider();
  google.setCustomParameters({ prompt: 'select_account' });
  return google;
}

/** Firebase's name for each way in, and back. */
const PROVIDER_ID: Record<SignInWay, string> = { password: 'password', google: 'google.com', microsoft: 'microsoft.com', yahoo: 'yahoo.com' };
const waysOf = (user: User): SignInWay[] => (Object.keys(PROVIDER_ID) as SignInWay[])
  .filter((way) => user.providerData.some((entry) => entry.providerId === PROVIDER_ID[way]));

function credentialFrom(provider: LoginProvider, error: unknown): AuthCredential | null {
  const failure = error as Parameters<typeof GoogleAuthProvider.credentialFromError>[0];
  return provider === 'google' ? GoogleAuthProvider.credentialFromError(failure) : OAuthProvider.credentialFromError(failure);
}

export function createFirebaseBackend(app: FirebaseApp, auth: Auth, db: Firestore, providers: LoginProvider[] = ['google']): AccountBackend {
  const toUser = (user: { uid: string; email: string | null; displayName: string | null; photoURL: string | null; providerData?: { providerId: string }[] }): AccountUser => ({
    uid: user.uid,
    email: user.email ?? user.displayName ?? 'Your account',
    photoURL: user.photoURL ?? undefined,
    usesGoogle: user.providerData?.some((entry) => entry.providerId === 'google.com') ?? false,
  });
  // A refused button sign-in, kept only in memory for this visit, never saved anywhere.
  let waiting: (WaitingConnection & { credential: AuthCredential }) | null = null;
  /** After any successful sign-in to the same email, connect the sign-in that was refused. */
  const connectWaiting = async (user: User) => {
    const pending = waiting;
    if (!pending || (user.email ?? '').toLowerCase() !== pending.email.toLowerCase()) return user;
    waiting = null;
    try {
      const { user: linked } = await linkWithCredential(user, pending.credential);
      return linked;
    } catch {
      // Signing in still worked; the student can connect it later in Settings.
      return user;
    }
  };
  const current = () => {
    if (!auth.currentUser) throw Object.assign(new Error('Not signed in.'), { code: 'auth/no-current-user' });
    return auth.currentUser;
  };
  return {
    providers,
    watchUser(listener) {
      onAuthStateChanged(auth, (user) => listener(user ? toUser(user) : null));
    },
    async signIn(provider = 'google') {
      try {
        const { user } = await signInWithPopup(auth, providerFor(provider));
        return toUser(await connectWaiting(user));
      } catch (error) {
        const code = String((error as { code?: string }).code ?? '');
        const email = (error as { customData?: { email?: string } }).customData?.email;
        const credential = code.includes('account-exists-with-different-credential') ? credentialFrom(provider, error) : null;
        if (credential && email) waiting = { email, provider, credential };
        throw error;
      }
    },
    async signUpWithEmail(email, password) {
      const { user } = await createUserWithEmailAndPassword(auth, email, password);
      // The account works either way, and the student can ask for this email again in Settings.
      await sendEmailVerification(user).catch(() => undefined);
      return toUser(user);
    },
    async signInWithEmail(email, password) {
      const { user } = await signInWithEmailAndPassword(auth, email, password);
      return toUser(await connectWaiting(user));
    },
    async sendPasswordReset(email) {
      await sendPasswordResetEmail(auth, email);
    },
    async needsEmailConfirmation() {
      const { currentUser } = auth;
      if (!currentUser) return false;
      await reload(currentUser).catch(() => undefined);
      // Google only signs someone in after checking the address is theirs, so a password added to
      // a Google sign-in with the same email needs no second check.
      const sameEmail = (entry: { email: string | null }) => (entry.email ?? '').toLowerCase() === (currentUser.email ?? '').toLowerCase();
      if (currentUser.providerData.some((entry) => entry.providerId === 'google.com' && sameEmail(entry))) return false;
      return !currentUser.emailVerified && currentUser.providerData.some((entry) => entry.providerId === 'password');
    },
    async sendEmailConfirmation() {
      if (auth.currentUser) await sendEmailVerification(auth.currentUser);
    },
    async signOut() {
      await signOut(auth);
    },
    async signInWays() {
      const user = auth.currentUser;
      if (!user) return [];
      await reload(user).catch(() => undefined);
      return waysOf(user);
    },
    async signedInWith() {
      const used = (await auth.currentUser?.getIdTokenResult().catch(() => null))?.signInProvider;
      return (Object.keys(PROVIDER_ID) as SignInWay[]).find((way) => PROVIDER_ID[way] === used) ?? null;
    },
    async addSignInWay(provider) {
      const { user } = await linkWithPopup(current(), providerFor(provider));
      return waysOf(user);
    },
    async addPassword(password) {
      const user = current();
      if (!user.email) throw Object.assign(new Error('No email.'), { code: 'auth/missing-email' });
      const { user: linked } = await linkWithCredential(user, EmailAuthProvider.credential(user.email, password));
      return waysOf(linked);
    },
    async removeSignInWay(way) {
      const user = current();
      const ways = waysOf(user);
      if (ways.length <= 1) throw Object.assign(new Error('Last way in.'), { code: 'study-forge/last-sign-in-way' });
      const left = await unlink(user, PROVIDER_ID[way]);
      return waysOf(left);
    },
    async confirmIdentity() {
      const user = current();
      // Firebase only deletes an account signed in within the last few minutes.
      const last = Date.parse(user.metadata.lastSignInTime ?? '');
      if (Number.isFinite(last) && Date.now() - last < 4 * 60_000) return;
      const button = waysOf(user).find((way): way is LoginProvider => way !== 'password');
      if (!button) throw Object.assign(new Error('Sign in again.'), { code: 'auth/requires-recent-login' });
      await reauthenticateWithPopup(user, providerFor(button));
    },
    async deleteAccount() {
      await deleteUser(current());
    },
    waitingConnection: () => waiting && { email: waiting.email, provider: waiting.provider },
    forgetWaitingConnection() { waiting = null; },
    async pull(uid, since): Promise<PullResult> {
      try {
        const items: RemoteItem[] = [];
        let cursor = since;
        const start = Timestamp.fromMillis(Math.max(0, since - OVERLAP_MS));
        const base = query(collection(db, 'users', uid, 'items'), where('syncedAt', '>', start), orderBy('syncedAt'), limit(PAGE));
        let page = await getDocs(base);
        for (;;) {
          for (const snapshot of page.docs) {
            const data = snapshot.data();
            items.push({ collection: data.collection, id: data.id, json: data.json, deleted: data.deleted, rev: data.rev });
            cursor = Math.max(cursor, (data.syncedAt as Timestamp).toMillis());
          }
          if (page.docs.length < PAGE) break;
          page = await getDocs(query(base, startAfter(page.docs[page.docs.length - 1])));
        }
        return { items, cursor };
      } catch (error) {
        throw translate(error);
      }
    },
    watchChanges(uid, since, onChange) {
      // The lighter database library used everywhere else can't listen, so the full one loads
      // here, only for a signed-in student. A listener is told only about changed records, so
      // an idle account costs almost nothing, unlike checking on a timer.
      let stop = () => {};
      let cancelled = false;
      void (async () => {
        try {
          const live = await import('firebase/firestore');
          if (cancelled) return;
          const watched = live.query(
            live.collection(live.getFirestore(app), 'users', uid, 'items'),
            live.where('syncedAt', '>', live.Timestamp.fromMillis(since)),
          );
          stop = live.onSnapshot(watched, (snapshot) => {
            if (snapshot.docChanges().length > 0 && !snapshot.metadata.hasPendingWrites) onChange();
          }, () => {
            // Offline or refused: the regular checks on focus and reconnection still run.
          });
          if (cancelled) stop();
        } catch {
          // Couldn't start listening; syncing still happens on changes, focus and reconnection.
        }
      })();
      return () => { cancelled = true; stop(); };
    },
    async push(uid, items: PushItem[]) {
      try {
        return await runTransaction(db, async (transaction) => {
          const conflicts: string[] = [];
          const refs = items.map((item) => doc(db, 'users', uid, 'items', docId(item)));
          const current = await Promise.all(refs.map((ref) => transaction.get(ref)));
          items.forEach((item, index) => {
            const serverRev = current[index].exists() ? (current[index].data().rev as number) : 0;
            if (serverRev !== item.baseRev) {
              conflicts.push(itemKey(item.collection, item.id));
              return;
            }
            transaction.set(refs[index], {
              collection: item.collection, id: item.id, json: item.json, deleted: item.deleted, rev: item.rev, syncedAt: serverTimestamp(),
            });
          });
          return { conflicts };
        });
      } catch (error) {
        throw translate(error);
      }
    },
    async deleteAll(uid) {
      try {
        const items = collection(db, 'users', uid, 'items');
        for (;;) {
          const page = await getDocs(query(items, limit(PAGE)));
          if (page.empty) return;
          const batch = writeBatch(db);
          page.docs.forEach((snapshot) => batch.delete(snapshot.ref));
          await batch.commit();
        }
      } catch (error) {
        throw translate(error);
      }
    },
  };
}
