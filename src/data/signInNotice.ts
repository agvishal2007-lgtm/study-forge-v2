import type { SignInWay } from './accountBackend';
import { getActiveAccount } from './account';
import { loadBackend } from './sync';

export const SIGN_IN_LABEL: Record<SignInWay, string> = { password: 'Email and password', google: 'Google', microsoft: 'Microsoft', yahoo: 'Yahoo' };

/*
 * If a way to sign in was added on another device, this device says so once, so a surprise one is
 * noticed. Each device keeps its own list of the ways it has already seen, for each account.
 */
const key = () => { const uid = getActiveAccount()?.uid; return uid ? `study-forge-seen-ways:${uid}` : null; };

export function rememberWays(ways: SignInWay[]): void {
  const at = key();
  if (!at) return;
  try { localStorage.setItem(at, JSON.stringify(ways)); } catch { /* Nothing is lost: the notice may show again. */ }
}

/** Ways added since this device last looked. The first look only remembers what's there. */
export async function newSignInWays(): Promise<SignInWay[]> {
  const at = key();
  if (!at) return [];
  const ways = await (await loadBackend()).signInWays();
  if (ways.length === 0 || key() !== at) return [];
  let seen: unknown = null;
  try { seen = JSON.parse(localStorage.getItem(at) ?? 'null'); } catch { /* Treated as a first look. */ }
  if (!Array.isArray(seen)) { rememberWays(ways); return []; }
  const added = ways.filter((way) => !(seen as string[]).includes(way));
  if (added.length === 0) rememberWays(ways);
  return added;
}
