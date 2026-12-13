import { useState, useSyncExternalStore } from 'react';
import { checkForUpdate, getOfflineState, subscribeOffline, useNewVersion } from '../data/offline';

/**
 * Check for updates, in the ? Help menu. That menu is on every screen at every size, so this is its
 * only home. The menu stays open while it looks, so the answer shows where it was asked.
 */
export function UpdateMenuItem() {
  const { checksUpdates, updateWaiting } = useSyncExternalStore(subscribeOffline, getOfflineState);
  const [phase, setPhase] = useState<'idle' | 'checking' | 'current' | 'failed'>('idle');
  if (!checksUpdates) return null;
  const act = async () => {
    if (updateWaiting) { useNewVersion(); return; }
    if (phase === 'checking') return;
    setPhase('checking');
    const result = await checkForUpdate();
    setPhase(result === 'ready' ? 'idle' : result);
  };
  return (
    <button type="button" role="menuitem" data-testid="help-update" aria-disabled={(phase === 'checking' && !updateWaiting) || undefined} onClick={() => void act()}>
      <b>{updateWaiting ? 'Refresh to the new version' : 'Check for updates'}</b>
      <span className="muted small" role="status">
        {updateWaiting ? 'A new version is ready. Finish any recording first.'
          : phase === 'checking' ? 'Looking for a new version…'
          : phase === 'current' ? 'You have the newest version.'
          : phase === 'failed' ? "Couldn't check. Make sure you're online, then try again."
          : 'See if a newer Study Forge is out'}
      </span>
    </button>
  );
}
