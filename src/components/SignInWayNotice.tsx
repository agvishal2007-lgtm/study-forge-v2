import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { SignInWay } from '../data/accountBackend';
import { getActiveAccount } from '../data/account';
import { newSignInWays, rememberWays, SIGN_IN_LABEL } from '../data/signInNotice';
import { listOf } from '../data/format';
import { loadBackend } from '../data/sync';

/** Shown on Today when a way to sign in was added somewhere else, until the student answers it. */
export function SignInWayNotice() {
  const [added, setAdded] = useState<SignInWay[]>([]);
  const uid = getActiveAccount()?.uid;
  useEffect(() => {
    if (!uid) return undefined;
    let active = true;
    void newSignInWays().then((ways) => { if (active) setAdded(ways); }).catch(() => undefined);
    return () => { active = false; };
  }, [uid]);
  if (added.length === 0) return null;
  const known = async () => {
    setAdded([]);
    try { rememberWays(await (await loadBackend()).signInWays()); } catch { /* It asks again next time. */ }
  };
  return (
    <div className="notice" role="status" data-testid="new-sign-in-way">
      <p>{listOf(added.map((way) => SIGN_IN_LABEL[way]))} {added.length === 1 ? 'was' : 'were'} added as a way to sign in to your account. If that wasn’t you, remove {added.length === 1 ? 'it' : 'them'} in Settings.</p>
      <div className="row-actions">
        <button className="button" type="button" onClick={() => void known()}>That was me</button>
        <Link className="button" to="/settings/account">Check ways to sign in</Link>
      </div>
    </div>
  );
}
