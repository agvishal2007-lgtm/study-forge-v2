import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { SmartAdd } from './SmartAdd';
import { SOUNDS, anyPlaying, isPlaying, masterVolume, playSound, savedMix, setMasterVolume, soundInfo, stopAll, stopSound, subscribeFocus } from '../data/focusSounds';
import { setTodoPanelOpen, subscribeTodoPanel, todoPanelOpen } from './TodoPanel';
import { SyncBadge } from './SyncBadge';
import { UpdateMenuItem } from './UpdateCheck';
import { WalkthroughButton } from '../features/walkthrough/Walkthrough';
import { getActiveAccount, switchAccount } from '../data/account';
import { toggleLook, useIsDark } from '../data/theme';
import { getSyncState, loadBackend, signOutOfAccount, subscribeSync, syncNow } from '../data/sync';
import { allowsAccounts, useSchool } from '../data/schoolLevel';
import { setDisplayPref, useDisplayPrefs } from '../data/displayPrefs';

/** One tap between light and dark, and nothing else. Automatic options live only in Settings. */
function ThemeButton() {
  const dark = useIsDark();
  return (
    <button className="icon-button theme-button" data-testid="theme-toggle" data-shows={dark ? 'sun' : 'moon'} onClick={toggleLook} aria-label={dark ? 'Switch to Light Mode' : 'Switch to Dark Mode'} title={dark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {dark
          ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>
          : <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />}
      </svg>
    </button>
  );
}


/**
 * Simple Mode, one tap away on every screen. It is the same single setting as Settings →
 * Appearance → Simple Mode, so turning it on here turns it on there and everywhere else.
 * The name stays "Simple Mode" for screen readers; aria-pressed says whether it is on.
 */
function SimpleModeButton() {
  const simple = useDisplayPrefs().workspaceView === 'simple';
  const hint = simple ? 'Simple Mode is on. Tap to show the full layout.' : 'Simple Mode is off. Tap for a shorter, simpler layout.';
  return (
    <button
      type="button"
      className="icon-button simple-mode-button"
      data-testid="simple-mode-toggle"
      aria-pressed={simple}
      aria-label="Simple Mode"
      title={hint}
      onClick={() => setDisplayPref('workspaceView', simple ? 'full' : 'simple')}
    >
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
        {simple ? <path d="M8 12h8" /> : <><path d="M7.5 9h9M7.5 12h9M7.5 15h5" /></>}
      </svg>
      <span aria-hidden="true">Simple Mode</span>
    </button>
  );
}

/**
 * Sound, one tap away, beside light and dark. Starting it brings back the last mix the student
 * had; the first time, brown noise, which is the gentlest. Choosing and mixing stays in Settings,
 * because this button is for the moment you sit down to study, not for fiddling.
 */
/**
 * Sound from the top bar, with the choice of which sound right there.
 *
 * Tapping opens a short list rather than starting something unasked: five sounds is a choice, and
 * making one of them the one you always get is how a student ends up with the wrong noise or, as
 * happened, no audible noise at all. Each row starts and stops that sound on its own, so they can
 * be layered. Mixing, per-sound volume and the fading timer stay in Settings, where there is room.
 */
function SoundButton() {
  const [open, setOpen] = useState(false);
  const [, redraw] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const { pathname } = useLocation();
  useEffect(() => subscribeFocus(() => redraw((count) => count + 1)), []);
  // Moving to another screen closes it. Nothing is unmounted when the address changes, so without
  // this the menu hangs about over the new page — and the next tap on the button would close it
  // rather than open it, which reads as the button doing nothing.
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!wrap.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const on = anyPlaying();

  return (
    <div
      className="sound-menu-wrap"
      ref={wrap}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); button.current?.focus(); }
      }}
    >
      <button
        ref={button}
        className="icon-button sound-button"
        data-testid="sound-toggle"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-pressed={on}
        onClick={() => setOpen((now) => !now)}
        aria-label={on ? 'Focus sounds, playing' : 'Focus sounds'}
        title={on ? 'Focus sounds, playing' : 'Focus sounds'}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {on
            ? <><path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" /></>
            : <><path d="M4 11v2M8 9v6M12 11v2M16 9v6M20 11v2" /></>}
        </svg>
      </button>
      {open && (
        <div className="sound-menu" role="menu" aria-label="Focus sounds" data-testid="sound-menu">
          <SoundChoices onLeave={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}

/**
 * The sound choices themselves: the last mix, each sound, volume, stop, and the way to Settings.
 * The top bar's sound button shows them, and so does ⋯ More on a phone, so both work the same way.
 */
function SoundChoices({ onLeave }: { onLeave: () => void }) {
  const [, redraw] = useState(0);
  useEffect(() => subscribeFocus(() => redraw((count) => count + 1)), []);
  const on = anyPlaying();
  return (
    <>
      {/*
        * The mix the student last had, in one go. Choosing which sound is the point of this
        * menu, but someone who has already settled on a mix shouldn't have to rebuild it every
        * time — so it sits at the top when there is one and nothing is playing.
        */}
      {!on && savedMix().layers.length > 0 && (
        <button
          type="button"
          role="menuitem"
          data-testid="sound-last-mix"
          onClick={() => savedMix().layers.forEach((layer) => playSound(layer.id, layer.volume))}
        >
          <b>Play my last mix</b>
          <span className="muted small">
            {savedMix().layers.map((layer) => soundInfo(layer.id)?.name ?? layer.id).join(', ')}
          </span>
        </button>
      )}
      {SOUNDS.map((sound) => {
        const playing = isPlaying(sound.id);
        return (
          <button
            key={sound.id}
            type="button"
            role="menuitemcheckbox"
            aria-checked={playing}
            data-testid={`sound-pick-${sound.id}`}
            // Started straight from the press, because a phone only allows sound then.
            onClick={() => (playing ? stopSound(sound.id) : playSound(sound.id, 0.5))}
          >
            <b>{sound.name}</b>
            <span className="muted small">{playing ? 'Playing — tap to stop' : sound.what}</span>
          </button>
        );
      })}
      {/*
        * Volume belongs next to the choice. Going to Settings to turn something down while
        * trying to work is the kind of trip that stops people using it at all.
        */}
      <label className="sound-menu-volume">
        Volume
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(masterVolume() * 100)}
          aria-label="Volume for focus sounds"
          data-testid="sound-volume"
          onChange={(event) => setMasterVolume(Number(event.target.value) / 100)}
        />
        <span className="muted small" data-testid="sound-volume-shown">{Math.round(masterVolume() * 100)}%</span>
      </label>
      {on && (
        <button type="button" role="menuitem" className="sound-menu-stop" data-testid="sound-stop-all" onClick={() => stopAll()}>
          Stop all sounds
        </button>
      )}
      <Link className="sound-menu-more" role="menuitem" to="/settings/sounds?go=focus-sounds" onClick={onLeave}>
        Mixing, volume and a fading timer
      </Link>
    </>
  );
}

/**
 * ⋯ More, for phones, where the bar is kept short. It holds the to-do list, light/dark and
 * focus sounds — the same three that stay on the bar on tablets and computers — so each is still two
 * taps away, and a check for a new version, which is in the ? menu at every size too. CSS decides when it shows; nothing here measures the screen.
 */
function MoreButton() {
  const [open, setOpen] = useState(false);
  const [sounds, setSounds] = useState(false);
  const [todoOpen, setTodoOpen] = useState(todoPanelOpen());
  const [, redraw] = useState(0);
  const dark = useIsDark();
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const { pathname } = useLocation();
  useEffect(() => subscribeTodoPanel(() => setTodoOpen(todoPanelOpen())), []);
  useEffect(() => subscribeFocus(() => redraw((count) => count + 1)), []);
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => { if (!open) setSounds(false); }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!wrap.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const playing = anyPlaying();
  const icon = (paths: ReactNode) => (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths}</svg>
  );

  return (
    <div
      className="topbar-more-wrap"
      ref={wrap}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); button.current?.focus(); }
      }}
    >
      <button
        ref={button}
        type="button"
        className="icon-button more-button"
        data-testid="topbar-more"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="More tools"
        title="More tools: to-do list, focus sounds, light and dark, updates"
        onClick={() => setOpen((now) => !now)}
      >
        {icon(<><circle cx="5" cy="12" r="1.3" fill="currentColor" /><circle cx="12" cy="12" r="1.3" fill="currentColor" /><circle cx="19" cy="12" r="1.3" fill="currentColor" /></>)}
      </button>
      {open && (
        <div className="sound-menu topbar-more-menu" role="menu" aria-label="More tools" data-testid="topbar-more-menu">
          <button type="button" role="menuitem" className="more-item" data-testid="more-todo"
            onClick={() => { setTodoPanelOpen(!todoOpen); setOpen(false); }}>
            {icon(<><path d="m3 6.5 1.8 1.8L8 5" /><path d="m3 13.5 1.8 1.8L8 12" /><path d="M11 7h10M11 14h10M11 20h7" /></>)}
            <b>{todoOpen ? 'Close your to-do list' : 'Open your to-do list'}</b>
          </button>
          <button type="button" role="menuitem" className="more-item" data-testid="more-theme"
            onClick={() => { toggleLook(); setOpen(false); }}>
            {dark
              ? icon(<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>)
              : icon(<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />)}
            <b>{dark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}</b>
          </button>
          <button type="button" role="menuitem" className="more-item" data-testid="more-sounds"
            aria-expanded={sounds} onClick={() => setSounds((now) => !now)}>
            {icon(<path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" />)}
            <b>{playing ? 'Focus sounds, playing' : 'Focus sounds'}</b>
          </button>
          {sounds && (
            <div className="more-sounds" role="group" aria-label="Focus sounds" data-testid="sound-menu">
              <SoundChoices onLeave={() => setOpen(false)} />
            </div>
          )}
          <UpdateMenuItem className="more-item" testId="more-update"
            icon={icon(<><path d="M20 11a8 8 0 1 0-2.3 6.2" /><path d="M20 4.5V11h-6.5" /></>)} />
        </div>
      )}
    </div>
  );
}

/** The to-do list, one tap away and staying where it is put, so it can be seen while working. */
function TodoButton() {
  const [open, setOpen] = useState(todoPanelOpen());
  useEffect(() => subscribeTodoPanel(() => setOpen(todoPanelOpen())), []);
  return (
    <button
      className="icon-button todo-button"
      data-testid="todo-toggle"
      aria-pressed={open}
      onClick={() => setTodoPanelOpen(!open)}
      aria-label={open ? 'Close your to-do list' : 'Open your to-do list'}
      title={open ? 'Close your to-do list' : 'Open your to-do list'}
    >
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m3 6.5 1.8 1.8L8 5" /><path d="m3 13.5 1.8 1.8L8 12" /><path d="M11 7h10M11 14h10M11 20h7" />
      </svg>
    </button>
  );
}

function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-2.91 1.2V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-2.91-1.2l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0-1.2-2.91H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.2-2.91l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01A1.7 1.7 0 0 0 10 3.09V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55h.01a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.55 1h.09a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.52.99Z" />
    </svg>
  );
}

function Avatar({ photoURL, email }: { photoURL?: string; email: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [photoURL]);
  if (photoURL && !failed) {
    // Google's picture links can refuse requests that say which site they came from.
    return <img className="avatar" src={photoURL} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
  }
  return <span className="avatar avatar-letter" aria-hidden="true">{(email[0] ?? '?').toUpperCase()}</span>;
}

function SignedOut({ more }: { more: ReactNode }) {
  // Getting this ready early means the sign-in window can open as soon as it's tapped.
  const canSignIn = allowsAccounts(useSchool().level);
  useEffect(() => { if (canSignIn) void loadBackend().catch(() => undefined); }, [canSignIn]);
  return (
    <>
      <Link className="icon-button" to="/settings" aria-label="Settings" title="Settings"><GearIcon /></Link>
      {more}
      {/*
        * On a phone this button shows "Log in" rather than "Log In / Sign Up". The full wording is
        * 109px of a 360px bar, which is what left the + button off the edge once the help button
        * came back. Its accessible name stays the full phrase, so a screen reader and anything
        * looking for it are unaffected — only the visible wording is shorter where room is short,
        * and the page it opens offers both anyway.
        */}
      {canSignIn && (
        <Link className="button primary" to="/auth" data-tour="account" aria-label="Log In / Sign Up">
          <span className="wide-label">Log In / Sign Up</span>
          <span className="narrow-label">Log in</span>
        </Link>
      )}
    </>
  );
}

function SignedIn({ more }: { more: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [account, setAccount] = useState(getActiveAccount());
  const sync = useSyncExternalStore(subscribeSync, getSyncState);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const refresh = () => setAccount(getActiveAccount());
    window.addEventListener('study-forge-account-updated', refresh);
    return () => window.removeEventListener('study-forge-account-updated', refresh);
  }, []);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        menu.current?.querySelector<HTMLButtonElement>('.avatar-button')?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const signOut = async () => {
    setOpen(false);
    setBusy(true);
    setFailure('');
    try {
      // Save anything recent if it's quick. A slow connection never holds this up, because the
      // work stays on this device and saves online the next time this student signs in.
      await Promise.race([syncNow(), new Promise((resolve) => setTimeout(resolve, 3000))]);
      await signOutOfAccount();
      switchAccount(null);
    } catch (error) {
      setFailure(`Signing out didn't finish. ${(error as Error).message}`);
      setBusy(false);
    }
  };

  if (!account) return null;
  const syncLine = sync.phase === 'synced' ? 'Synced across devices' : sync.phase === 'syncing' ? 'Syncing…' : sync.phase === 'off' ? ''
    : sync.phase === 'offline' ? 'Offline, waiting to sync' : sync.phase === 'error' ? 'Sync failed, retrying' : 'Not syncing right now';
  return (
    <div className="account-menu" ref={menu} data-tour="account">
      <SyncBadge />
      {more}
      <button
        className="avatar-button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`Account menu for ${account.email}`}
        disabled={busy}
        onClick={() => setOpen(!open)}
      >
        <Avatar photoURL={account.photoURL} email={account.email} />
      </button>
      {open && (
        <div className="account-dropdown" data-testid="account-dropdown">
          <p className="account-email">{account.email}</p>
          {syncLine && <p className="muted account-sync">{syncLine}</p>}
          <Link className="dropdown-item" to="/settings" onClick={() => setOpen(false)}>Settings</Link>
          <button className="dropdown-item" onClick={() => void signOut()}>Sign out</button>
        </div>
      )}
      {failure && <p className="topbar-message error" role="alert">{failure}</p>}
    </div>
  );
}

// A shortcut to the existing Search screen, not a second search index or dialog.
const SEARCH_SHORTCUT_PAGES = new Set(['/', '/courses', '/library', '/planner', '/calendar', '/study', '/notes', '/cards', '/practice', '/exams', '/progress', '/trash', '/search']);
function WorkspaceSearchLink() {
  const location = useLocation();
  const navigate = useNavigate();
  const hotkey = /Mac|iPad|iPhone/i.test(navigator.userAgent) ? '⌘ K' : 'Ctrl K';
  useEffect(() => {
    const focusSearch = () => document.getElementById('study-forge-search-input')?.focus();
    const handler = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey
        || event.key.toLowerCase() !== 'k' || !SEARCH_SHORTCUT_PAGES.has(location.pathname)) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable], [role="textbox"]')) return;
      if (document.querySelector('dialog[open], [data-testid="tour-card"]')) return;
      event.preventDefault();
      if (location.pathname === '/search') focusSearch();
      else navigate('/search', { state: { shortcutSearchFocus: true } });
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [location.pathname, navigate]);
  useEffect(() => {
    if (location.pathname !== '/search' || !location.state?.shortcutSearchFocus) return;
    const frame = requestAnimationFrame(() => document.getElementById('study-forge-search-input')?.focus());
    return () => cancelAnimationFrame(frame);
  }, [location.pathname, location.key, location.state]);

  return <Link className="icon-button topbar-search" to="/search" aria-label="Search" title={`Search (${hotkey})`} aria-keyshortcuts="Control+K Meta+K">
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>
    <span aria-hidden="true">Search</span><kbd aria-hidden="true">{hotkey}</kbd>
  </Link>;
}

/** The top-right corner on every screen. */
export function AccountMenu() {
  return (
    <nav className={getActiveAccount() ? 'topbar is-signed-in' : 'topbar'} aria-label="Account">
      <SmartAdd />
      <WorkspaceSearchLink />
      {/*
        * Eight controls plus the account button do not fit a phone: at 393px the + button sat at
        * x = -19 and at 320px both + and Search were off the screen entirely — the "I can't even
        * press it" problem, measured. So the to-do list, sounds and light/dark sit together, and on
        * every phone (600px and narrower) they move into ⋯ More.
        * +, Search, Simple Mode, help and the account controls stay on the bar at every size.
        */}
      <span className="topbar-extras">
        <TodoButton />
        <SoundButton />
        <ThemeButton />
      </span>
      <SimpleModeButton />
      {/*
        * The help button stays here at every size. It was moved into the account menu to make room
        * and that was wrong twice over: it is where people look for help, and the menu entry then
        * went to Settings instead of offering the choice. Measured, it fits — 360px has 51px spare
        * and a signed-in bar has far more, since the avatar replaces the wide sign-in button. Only
        * a 320px screen signed out runs short, and there the bar slides sideways rather than
        * shrinking a tap target below 40px.
        */}
      <WalkthroughButton />
      {/* ⋯ More sits last among the tools, right before the account picture or Log in, where a
        * "more" button is usually found. */}
      {getActiveAccount() ? <SignedIn more={<MoreButton />} /> : <SignedOut more={<MoreButton />} />}
    </nav>
  );
}
