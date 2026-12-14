export interface AccountUser {
  uid: string;
  email: string;
  photoURL?: string;
  usesGoogle?: boolean;
}

export type LoginProvider = 'google' | 'microsoft' | 'yahoo';
/** A way into an account: one of the sign-in buttons, or an email and password. */
export type SignInWay = 'password' | LoginProvider;
/** A sign-in that was refused because its email already has an account, kept until it can be connected. */
export interface WaitingConnection {
  email: string;
  provider: LoginProvider;
}

export type SyncCollection = 'courses' | 'topics' | 'notes' | 'lessons' | 'checkpoints' | 'checkpointProgress' | 'plannerItems' | 'decks' | 'cards' | 'cardProgress' | 'practiceSets' | 'practiceQuestions' | 'practiceAttempts' | 'examResults' | 'calendarEvents' | 'studyDays' | 'studyTime' | 'resourceLinks' | 'gradeCategories' | 'materials' | 'transcripts' | 'settings' | 'studyState';

export interface RemoteItem {
  collection: SyncCollection;
  id: string;
  json: string;
  deleted: boolean;
  rev: number;
}

export interface PushItem extends RemoteItem {
  /** The version this device last saw. If the server has moved on, the write is refused. */
  baseRev: number;
}

export interface PullResult {
  items: RemoteItem[];
  cursor: number;
}

export type BackendErrorKind = 'offline' | 'quota' | 'denied' | 'other';

export class BackendError extends Error {
  kind: BackendErrorKind;

  constructor(kind: BackendErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

/** Everything the app needs from the online service, so the sync rules don't depend on one vendor. */
export interface AccountBackend {
  watchUser(listener: (user: AccountUser | null) => void): void;
  /** The sign-in buttons this site has been set up for. */
  providers: LoginProvider[];
  signIn(provider?: LoginProvider): Promise<AccountUser>;
  signUpWithEmail(email: string, password: string): Promise<AccountUser>;
  signInWithEmail(email: string, password: string): Promise<AccountUser>;
  sendPasswordReset(email: string): Promise<void>;
  /** True when this account uses a password and its email hasn't been confirmed yet. */
  needsEmailConfirmation(): Promise<boolean>;
  sendEmailConfirmation(): Promise<void>;
  /** The ways the signed-in student can get into this same account. */
  signInWays(): Promise<SignInWay[]>;
  /** The way used for the sign-in that's open on this device now, if it can be known. */
  signedInWith(): Promise<SignInWay | null>;
  /** Connects another sign-in button to this account, so either way opens the same work. */
  addSignInWay(provider: LoginProvider): Promise<SignInWay[]>;
  /** Adds an email and password as a backup way in. The password is Study Forge's own. */
  addPassword(password: string): Promise<SignInWay[]>;
  /** Removes one way in. Refused when it is the last one, so nobody is locked out. */
  removeSignInWay(way: SignInWay): Promise<SignInWay[]>;
  /**
   * When a button sign-in finds the email already has an account, the refused sign-in waits
   * here. The next successful sign-in to that email connects it, so it works from then on.
   */
  waitingConnection(): WaitingConnection | null;
  forgetWaitingConnection(): void;
  /**
   * Deleting an account needs a fresh sign-in. Opens the sign-in window again when the last one
   * was a while ago; a password-only account is asked to sign out and back in instead.
   */
  confirmIdentity(): Promise<void>;
  /** Deletes the sign-in itself. The online copy of the work is deleted first, separately. */
  deleteAccount(): Promise<void>;
  signOut(): Promise<void>;
  pull(uid: string, since: number): Promise<PullResult>;
  /** Writes what it can and returns the items refused because another device got there first. */
  push(uid: string, items: PushItem[]): Promise<{ conflicts: string[] }>;
  /**
   * Calls back soon after another device saves something newer than `since`. Returns a stop
   * function. Only changes are delivered, so an idle account costs almost nothing.
   */
  watchChanges(uid: string, since: number, onChange: () => void): () => void;
  deleteAll(uid: string): Promise<void>;
}

export const itemKey = (collection: string, id: string) => `${collection}/${id}`;
