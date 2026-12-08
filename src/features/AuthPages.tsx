import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { LEVEL_LABEL, getLevel, isDeviceOnly } from '../data/schoolLevel';
import { getActiveAccount, switchAccount } from '../data/account';
import type { AccountBackend, AccountUser, LoginProvider } from '../data/accountBackend';
import { describeAuthFailure, looksLikeEmail, signUpProblems } from '../data/authMessages';
import { forgetKnownAccounts, listKnownAccounts, rememberAccount } from '../data/knownAccounts';
import { loadBackend } from '../data/sync';

const PROVIDER_LABEL: Record<LoginProvider, string> = { google: 'Google', microsoft: 'Microsoft', yahoo: 'Yahoo' };

/**
 * The entrance to Study Forge. Signing in is its own page, so none of the student dashboard is
 * here: no section navigation, no account bar, no recording or save controls. A student who
 * landed here by accident can leave again without an account, because accounts stay optional.
 */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="auth-shell">
      <main className="auth-box" id="content">
        <Link to="/" className="auth-brand">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
          Study Forge
        </Link>
        <div className="auth-card">{children}</div>
        <p className="auth-back"><Link to="/">Back to Study Forge</Link></p>
      </main>
    </div>
  );
}

/** Phones block a sign-in window that opens late, so this code is ready before any tap. */
function useBackend() {
  const [backend, setBackend] = useState<AccountBackend | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  useEffect(() => {
    let active = true;
    loadBackend().then(
      (loaded) => { if (active) setBackend(loaded); },
      () => { if (active) setLoadFailed(true); },
    );
    return () => { active = false; };
  }, []);
  return { backend, loadFailed };
}

function finish(user: AccountUser, method: string) {
  rememberAccount(user.email, method);
  // Switching accounts reloads the site, so choose where it lands first.
  window.location.hash = '#/';
  switchAccount({ uid: user.uid, email: user.email, photoURL: user.photoURL, usesGoogle: user.usesGoogle });
}

/**
 * One way in. The homepage has a single Log In / Sign Up button that lands here, and the two tabs
 * each have their own address (/login and /signup) so a direct link opens the right one.
 */
export function AuthTabsPage({ mode }: { mode: 'sign-in' | 'sign-up' }) {
  // Elementary and Middle school have no accounts, so there is nothing to log in to.
  if (isDeviceOnly()) {
    return (
      <div className="page auth-page" data-testid="no-accounts-here">
        <h1>Study Forge is on this device only</h1>
        <p>Study Forge is set to {LEVEL_LABEL[getLevel()]}, which keeps all your work on this device. There's no account to log in to, and nothing you do is sent anywhere.</p>
        <p>Everything still works: your {getLevel() === 'elementary' ? 'classes' : 'classes'}, notes, flashcards and files are all saved here. Make a backup from Settings to keep a copy.</p>
        <p><Link to="/courses">Go to your classes</Link> · <Link to="/settings">Settings</Link></p>
      </div>
    );
  }
  return (
    <>
      <nav className="auth-tabs" aria-label="Log in or sign up">
        <Link to="/login" className="auth-tab" aria-current={mode === 'sign-in' ? 'page' : undefined}>Log In</Link>
        <Link to="/signup" className="auth-tab" aria-current={mode === 'sign-up' ? 'page' : undefined}>Sign Up</Link>
      </nav>
      <AuthPage mode={mode} />
    </>
  );
}

export function AuthPage({ mode }: { mode: 'sign-in' | 'sign-up' }) {
  const signingUp = mode === 'sign-up';
  const { backend, loadFailed } = useBackend();
  const [params] = useSearchParams();
  const [email, setEmail] = useState(params.get('email') ?? '');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);

  useEffect(() => { setProblems([]); setPassword(''); setConfirm(''); }, [mode]);
  if (getActiveAccount()) return <Navigate to="/" replace />;

  const fail = (error: unknown, provider?: string) => {
    const message = describeAuthFailure(error, provider);
    setProblems(message ? [message] : []);
    setBusy(false);
  };

  const withProvider = (provider: LoginProvider) => {
    if (!backend) return;
    setBusy(true);
    setProblems([]);
    // Nothing is awaited before this call, so the window opens as part of the tap itself.
    backend.signIn(provider).then((user) => finish(user, PROVIDER_LABEL[provider]), (error) => fail(error, PROVIDER_LABEL[provider]));
  };

  const withEmail = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!backend) return;
    const found = signingUp ? signUpProblems(email, password, confirm) : [
      ...(looksLikeEmail(email) ? [] : ['Enter your email address.']),
      ...(password ? [] : ['Enter your password.']),
    ];
    setProblems(found);
    if (found.length > 0) return;
    setBusy(true);
    try {
      const user = signingUp ? await backend.signUpWithEmail(email.trim(), password) : await backend.signInWithEmail(email.trim(), password);
      finish(user, 'email and password');
    } catch (error) {
      fail(error);
    }
  };

  return (
    <div className="page auth-page">
      <h1>{signingUp ? 'Create your account' : 'Sign in'}</h1>
      <p className="muted">{signingUp ? 'Your courses, notes, and study progress then follow you between devices.' : 'Welcome back.'} An account is optional. Files and recordings stay on your device unless you choose to sync them through your Google Drive.</p>
      {loadFailed && <p className="error" role="alert">Sign-in couldn't load. Check your internet connection, then reload this page.</p>}
      <div className="auth-providers">
        {(backend?.providers ?? ['google' as LoginProvider]).map((provider) => (
          <button key={provider} className="button" disabled={!backend || busy} onClick={() => withProvider(provider)}>Continue with {PROVIDER_LABEL[provider]}</button>
        ))}
      </div>
      <p className="auth-divider"><span>or use your email</span></p>
      <form className="card-form" onSubmit={(event) => void withEmail(event)} noValidate>
        <label>Email<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>Password
          <input aria-label="Password" type={show ? 'text' : 'password'} autoComplete={signingUp ? 'new-password' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        {signingUp && (
          <label>Type the password again
            <input aria-label="Type the password again" type={show ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} />
          </label>
        )}
        <label className="auth-show"><input type="checkbox" checked={show} onChange={(event) => setShow(event.target.checked)} /> <span>Show password</span></label>
        {problems.length > 0 && <div className="error-box" role="alert" data-testid="auth-problems"><ul>{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul></div>}
        <div className="session-actions">
          <button className="button primary" type="submit" disabled={!backend || busy}>{busy ? 'One moment…' : signingUp ? 'Create account' : 'Sign in'}</button>
        </div>
      </form>
      <ul className="auth-links">
        {signingUp
          ? <li>Already have an account? <Link to="/login">Log in</Link></li>
          : <li>New here? <Link to="/signup">Create an account</Link></li>}
        <li><Link to="/forgot-password">Forgot your password?</Link></li>
        <li><Link to="/account-recovery">Forgot which email you used?</Link></li>
        <li><Link to="/privacy">Privacy Policy</Link> · <Link to="/terms">Terms of Use</Link></li>
      </ul>
    </div>
  );
}

export function ForgotPasswordPage() {
  const { backend } = useBackend();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState('');

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!backend) return;
    if (!looksLikeEmail(email)) {
      setProblem('Enter your email address.');
      return;
    }
    setBusy(true);
    setProblem('');
    try {
      await backend.sendPasswordReset(email.trim());
      setSent(true);
    } catch (error) {
      setProblem(describeAuthFailure(error));
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <div className="page auth-page">
        <h1>Check your email</h1>
        <p role="status" data-testid="reset-sent">If there's an account for {email.trim()}, a link to choose a new password is on its way. It can take a few minutes, so check your spam folder too.</p>
        <p className="muted">If you signed up with Google, Microsoft or Yahoo, use that button to sign in instead.</p>
        <p><Link className="button primary" to="/sign-in">Back to sign in</Link></p>
      </div>
    );
  }
  return (
    <div className="page auth-page">
      <h1>Reset your password</h1>
      <p className="muted">Enter your email, and we'll send a link to choose a new password.</p>
      <form className="card-form" onSubmit={(event) => void send(event)} noValidate>
        <label>Email<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        {problem && <p className="error" role="alert">{problem}</p>}
        <div className="session-actions"><button className="button primary" type="submit" disabled={!backend || busy}>Send reset link</button></div>
      </form>
      <ul className="auth-links">
        <li><Link to="/login">Back to log in</Link></li>
        <li><Link to="/account-recovery">Forgot which email you used?</Link></li>
      </ul>
    </div>
  );
}

export function ForgotEmailPage() {
  const [known, setKnown] = useState(listKnownAccounts);
  return (
    <div className="page auth-page">
      <h1>Find your email</h1>
      <p className="muted">Study Forge can't look up an account by name or phone, because that would let anyone find out who has an account. These can help you remember:</p>
      <section aria-labelledby="known-heading">
        <h2 id="known-heading">Used in this browser</h2>
        {known.length > 0
          ? (
            <>
              <ul className="planner-list" data-testid="known-accounts">
                {known.map((entry) => <li className="planner-row" key={entry.hint}><div className="planner-main"><strong>{entry.hint}</strong><span className="muted file-meta">Signed in with {entry.method}</span></div></li>)}
              </ul>
              <p><button className="text-button" onClick={() => { forgetKnownAccounts(); setKnown([]); }}>Remove these hints from this browser</button></p>
            </>
          )
          : <p className="muted">No accounts have been used in this browser. Try the device you usually use.</p>}
      </section>
      <section aria-labelledby="tips-heading">
        <h2 id="tips-heading">Other places to look</h2>
        <ul className="plain-list">
          <li>Try your school email and your personal email.</li>
          <li>Search each inbox for "Study Forge". We sent a confirmation email when you signed up with an email and password.</li>
          <li>Check your browser's or phone's saved passwords for this site.</li>
          <li>If you used Google, Microsoft or Yahoo, you don't need to remember an email. Just use that button.</li>
        </ul>
      </section>
      <p><Link className="button primary" to="/sign-in">Back to sign in</Link></p>
    </div>
  );
}

export function PrivacyPage() {
  return (
    <div className="page auth-page legal-page" data-testid="privacy">
      <h1>Privacy Policy</h1>
      <PrivacyContent />
      <p><Link to="/terms">Terms of Use</Link> · <Link to="/">Go to Today</Link></p>
    </div>
  );
}

/** The policy itself, shown on its own page and in the agreement window. */
export function PrivacyContent() {
  return (
    <>
      <p className="muted">What Study Forge keeps, where it's kept, and how to remove it. Last updated 17 November 2026.</p>
      <h2>Without an account</h2>
      <p>Your courses, notes, files and everything else you make stay in your browser on your device. Study Forge doesn't upload any of it. Opening any page does still reach GitHub Pages, which hosts the site, and a host like that normally sees technical details such as your IP address and which browser you use. Screens that offer Google or Dropbox load a small piece of those companies' code when you use them.</p>
      <h2>Elementary and Middle school</h2>
      <p>Choosing Elementary school or Middle school keeps Study Forge on that one device. Account sign-in, syncing, Google Calendar, Google Classroom, Google Drive and Dropbox are all switched off, so none of your work leaves the device. Study Forge never asks anyone's age, and school level isn't a statement of age — a 13-year-old can be in 8th grade. Because no age is collected or checked, this is a smaller-footprint way to use Study Forge rather than a verified parental-consent arrangement: it hasn't had an independent children's privacy review, so please don't assume it is certified for children's use. Visiting the site still reaches its host, as above.</p>
      <h2>With an account</h2>
      <ul className="plain-list">
        <li>Your email address, plus your name and picture if you sign in with Google, Microsoft or Yahoo, are used to sign you in.</li>
        <li>What you create is saved online so it can follow you to your other devices: courses, topics, notes, lessons, planner items, calendar items, flashcards, practice questions, your progress and study in progress, transcripts, the names and places of your files, and settings such as light or dark mode.</li>
        <li>That includes the record you keep of your school years: your terms, and any credits and final grades you type in yourself. Study Forge never works a grade out for you and never gets one from your school. It is your own record, not a transcript, and your school's records are the real ones.</li>
        <li>Files and recordings themselves aren't saved online by Study Forge. If you turn on Sync files with my Google Drive, they're copied to a Study Forge folder in your own Google Drive, which only you control. Study Forge can only see the files it put there.</li>
        <li>This is stored in Google's Firebase service. Other students can't read it, but whoever runs this site could technically view it, so don't save anything you wouldn't want seen.</li>
      </ul>
      <h2>Files from Google Drive</h2>
      <p>Study Forge only gets the files you pick (the same goes for Dropbox, where it's offered). They're copied to your device. Screens where you add files load a small piece of code from Google, so the button is ready when you tap it.</p>
      <h2>Lecture transcripts and the calculator</h2>
      <p>Transcripts are made on your device by a speech model downloaded once from the internet. Your recordings aren't uploaded to make them. The calculator also works entirely on your device. On Elementary and Middle school, where everything otherwise stays on the device, that one download is the only thing that reaches out, and Study Forge says so before you start a transcript.</p>
      <h2>Focus sounds</h2>
      <p>The background sounds are made by your browser as they play, from noise and filters. Nothing is downloaded, nothing is recorded, and your microphone isn't used. Which sounds you picked and how loud they were is remembered on your device, and syncs with your other settings if you have an account.</p>
      <h2>Pictures of your schedule</h2>
      <p>A picture of your schedule is read on your device and isn't uploaded or saved. Only the classes you choose to save are kept.</p>
      <h2>Google Calendar</h2>
      <p>If you connect Google Calendar, Study Forge can only read it, and never adds, changes, or deletes anything there. It reads your main calendar and school calendars, or the ones you choose, when you connect it, press Refresh calendars, or open Calendar shortly after that. Items you keep are saved in Study Forge. With an account, they're also saved online with the rest of your text, and Delete my online copy removes them. Google's permission is kept only while the page is open. You can disconnect in Calendar, or remove Study Forge in your Google account settings.</p>
      <h2>Google Classroom</h2>
      <p>If you connect Google Classroom, Study Forge can only read it. It asks for two permissions and no others: to see the classes you are in, and to see the work set for you in them. It cannot post, comment, hand anything in, change a grade, or see anyone else's work or marks. It reads them when you connect it or press Get the latest, never on its own. Nothing is added to Study Forge until you have seen a list of what would be added and agreed to it. Work you have already finished is never marked unfinished by a later import, and a class you rename keeps your name, because classes are matched by their Classroom identifier rather than by their name. Items you keep are saved in Study Forge, and with an account are saved online with the rest of your text, which Delete my online copy removes. Google's permission is kept only while the page is open. You can disconnect on the Google Classroom screen, or remove Study Forge in your Google account settings. If your school manages your Google account, Google will refuse this until your school's administrator allows Study Forge; that is Google's rule for school accounts, and Study Forge cannot change it. Classroom is switched off entirely at the Elementary and Middle school levels, along with everything else that leaves the device.</p>
      <h2>Cookies and storage in your browser</h2>
      <p>Study Forge doesn't use advertising or tracking cookies, and doesn't use analytics. It stores your work and your settings, such as light or dark mode, in your own browser so they're there next time. When you sign in, Google's Firebase keeps you signed in the same way. Clearing your browser's data for this site removes what's stored on this device.</p>
      <h2>Advertising and selling data</h2>
      <p>Study Forge has no ads and doesn't sell your information.</p>
      <h2>Removing your data</h2>
      <p>While signed in, open Settings and use Delete my online copy in the Account section. That also covers anything from signing in with Google, Microsoft or Yahoo. Copies in your own Google Drive stay there until you delete them in Drive. To stop those companies sharing your details, remove Study Forge in your account settings with them.</p>
    </>
  );
}
