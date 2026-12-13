import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { checkForUpdate, getOfflineState, subscribeOffline, useNewVersion } from '../data/offline';

/** Looking for a new version, shared by Settings, the ? Help menu and ⋯ More. */
function useUpdateCheck() {
  const { supported, updateWaiting } = useSyncExternalStore(subscribeOffline, getOfflineState);
  const [phase, setPhase] = useState<'idle' | 'checking' | 'current' | 'failed'>('idle');
  const act = async () => {
    if (updateWaiting) { useNewVersion(); return; }
    if (phase === 'checking') return;
    setPhase('checking');
    const result = await checkForUpdate();
    setPhase(result === 'ready' ? 'idle' : result);
  };
  return {
    supported,
    ready: updateWaiting,
    checking: phase === 'checking' && !updateWaiting,
    label: updateWaiting ? 'Refresh to the new version' : 'Check for updates',
    status: updateWaiting ? 'A new version is ready. Finish any recording first.'
      : phase === 'checking' ? 'Looking for a new version…'
      : phase === 'current' ? 'You have the newest version.'
      : phase === 'failed' ? "Couldn't check. Make sure you're online, then try again."
      : '',
    act: () => { void act(); },
  };
}

/** Settings → Install Study Forge. */
export function UpdateCheck() {
  const update = useUpdateCheck();
  if (!update.supported) return null;
  return (
    <>
      <h3>Updates</h3>
      <p role="status" data-testid="update-status">{update.status || 'Study Forge looks for new versions by itself. You can also check now, here or in the ? Help menu.'}</p>
      <p><button className={update.ready ? 'button primary' : 'button'} type="button" disabled={update.checking} onClick={update.act}>{update.label}</button></p>
    </>
  );
}

/** One row in a top-bar menu. The menu stays open, so the answer shows where it was asked. */
export function UpdateMenuItem({ className, icon, testId }: { className?: string; icon?: ReactNode; testId: string }) {
  const update = useUpdateCheck();
  if (!update.supported) return null;
  return (
    <button type="button" role="menuitem" className={className} data-testid={testId} aria-disabled={update.checking || undefined} onClick={update.act}>
      {icon}
      <span className="update-row">
        <b>{update.label}</b>
        <span className="muted small" role="status">{update.status || 'See if a newer Study Forge is out'}</span>
      </span>
    </button>
  );
}
