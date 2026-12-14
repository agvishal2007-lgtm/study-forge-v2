import { useEffect, useState, type FormEvent } from 'react';
import type { LoginProvider, SignInWay } from '../data/accountBackend';
import { getActiveAccount, updateAccountDetails } from '../data/account';
import { describeAuthFailure, MIN_PASSWORD } from '../data/authMessages';
import { loadBackend } from '../data/sync';
import { rememberWays, SIGN_IN_LABEL as LABEL } from '../data/signInNotice';

/**
 * One account, several ways in. If Google sign-in ever stops working, a backup way (a password,
 * or Yahoo or Microsoft) opens the very same account, with the same synced work.
 */
export function SignInWays({ email }: { email: string }) {
  const [ways, setWays] = useState<SignInWay[] | null>(null);
  const [used, setUsed] = useState<SignInWay | null>(null);
  const [offered, setOffered] = useState<LoginProvider[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [done, setDone] = useState('');
  const [addingPassword, setAddingPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');

  useEffect(() => {
    let active = true;
    void loadBackend().then(async (backend) => {
      const found = await backend.signInWays();
      if (active) { setWays(found); setOffered(backend.providers); }
      const now = await backend.signedInWith().catch(() => null);
      if (active) setUsed(now);
    }).catch(() => { if (active) setWays([]); });
    return () => { active = false; };
  }, []);

  /** Run one change, then show the new list and say what happened. */
  const change = async (action: () => Promise<SignInWay[]>, success: string, label?: string) => {
    setBusy(true);
    setFailure('');
    setDone('');
    try {
      const next = await action();
      setWays(next);
      setDone(success);
      rememberWays(next);
      // Google-only tools (Drive, Calendar, Classroom) follow whether Google is connected.
      const account = getActiveAccount();
      if (account) updateAccountDetails({ ...account, usesGoogle: next.includes('google') });
      return true;
    } catch (error) {
      setFailure(describeAuthFailure(error, label) || 'That didn’t finish. Try again.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const savePassword = async (event: FormEvent) => {
    event.preventDefault();
    if (password.length < MIN_PASSWORD) { setFailure(`Choose a password with at least ${MIN_PASSWORD} characters.`); return; }
    if (password !== again) { setFailure('The two passwords don’t match.'); return; }
    const added = await change(async () => (await loadBackend()).addPassword(password), `You can now also sign in with ${email} and this password.`);
    if (added) { setAddingPassword(false); setPassword(''); setAgain(''); }
  };

  if (!ways) return <p className="muted small">Checking how you sign in…</p>;
  const missing = offered.filter((provider) => !ways.includes(provider));
  return (
    <section aria-labelledby="sign-in-ways" className="dash-card" data-testid="sign-in-ways">
      <h3 id="sign-in-ways">Ways to sign in</h3>
      <p className="muted small">Every way here opens this same account and all your synced work. Add a backup, so you can still get in if one way stops working.</p>
      {ways.length > 0 && <ul className="plain-list sign-in-way-list">
        {ways.map((way) => <li key={way} className="sign-in-way">
          <span><strong>{LABEL[way]}</strong>{way === 'password' && <span className="muted small"> · {email}</span>}</span>
          {ways.length > 1 && <button className="text-button danger-text" type="button" disabled={busy} aria-label={`Remove ${LABEL[way]} sign-in`}
            onClick={() => void change(async () => (await loadBackend()).removeSignInWay(way), `${LABEL[way]} sign-in was removed. Your work wasn’t changed.`)}>Remove</button>}
        </li>)}
      </ul>}
      {used && ways.length > 1 && <p className="muted small">You’re signed in with {used === 'password' ? 'your email and password' : LABEL[used]} right now.</p>}
      {ways.length === 1 && <p className="muted small">You have one way in right now. It can’t be removed until you add another.</p>}
      {(missing.length > 0 || !ways.includes('password')) && <div className="session-actions sign-in-way-add">
        {missing.map((provider) => <button key={provider} className="button" type="button" disabled={busy}
          onClick={() => void change(async () => (await loadBackend()).addSignInWay(provider), `${LABEL[provider]} is connected. Either way now opens this account.`, LABEL[provider])}>
          Add {LABEL[provider]}
        </button>)}
        {!ways.includes('password') && !addingPassword && <button className="button" type="button" disabled={busy} onClick={() => { setAddingPassword(true); setFailure(''); setDone(''); }}>
          Add a password
        </button>}
      </div>}
      {addingPassword && <form className="card-form" onSubmit={(event) => void savePassword(event)} data-testid="add-password">
        <p className="muted small">You’ll sign in with <bdi>{email}</bdi> and this password. Make it a new password just for Study Forge, not the one for your email account.</p>
        <label>New password<input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        <label>Type it again<input type="password" autoComplete="new-password" value={again} onChange={(event) => setAgain(event.target.value)} /></label>
        <div className="session-actions">
          <button className="button primary" type="submit" disabled={busy}>Save password</button>
          <button className="button" type="button" onClick={() => { setAddingPassword(false); setPassword(''); setAgain(''); setFailure(''); }}>Cancel</button>
        </div>
      </form>}
      {failure && <p className="error" role="alert">{failure}</p>}
      {done && <p className="notice" role="status">{done}</p>}
    </section>
  );
}
