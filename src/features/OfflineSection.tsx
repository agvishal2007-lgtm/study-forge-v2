import { useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { OfflinePacksSection } from './OfflinePacksSection';
import { checkForUpdate, getOfflineState, installApp, subscribeOffline, useNewVersion } from '../data/offline';

const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function OfflineSection() {
  const { supported, ready, canInstall, installed } = useSyncExternalStore(subscribeOffline, getOfflineState);
  return (
    <>
    <section aria-labelledby="offline-heading" data-tour="offline" className="phone-install-guide">
      <h2 id="offline-heading">Install Study Forge</h2>
      <p>No App Store or payment. Open Study Forge from its own icon.</p>
      {installed && <p>You're using the installed app.</p>}
      {!installed && canInstall && <button className="button" onClick={() => void installApp()}>Install Study Forge</button>}
      {!installed && (
        <p className="muted" data-testid="install-help">
          {IS_IOS
            ? 'On iPhone or iPad, open this page in Safari to add it to your Home Screen.'
            : "On other devices, look for Install or Add to Home Screen in your browser's menu."}
        </p>
      )}
      <details open={IS_IOS && !installed}>
        <summary>iPhone and iPad setup</summary>
        <ol>
          <li>Open Study Forge in Safari and tap <strong>Share</strong>. If Share isn't visible, look in the page menu.</li>
          <li>Choose <strong>Add to Home Screen</strong>, turn on <strong>Open as Web App</strong> if shown, then tap <strong>Add</strong>.</li>
          <li>Open the new icon while online. Check that your classes, notes and files are there before deleting anything from Safari. Back up any work that hasn't synced.</li>
        </ol>
      </details>

      <h3>Use it offline</h3>
      <p data-testid="offline-status">
        {!supported && "This browser can't save Study Forge for offline use, so it needs the internet to open."}
        {supported && !ready && 'Saving Study Forge to this device for offline use…'}
        {supported && ready && 'Study Forge is saved on this device, so it opens without internet.'}
      </p>
      <p>To check, open Study Forge online from its icon. Once this page says it opens without internet, turn on Airplane Mode and make sure Wi-Fi is off. Reopen Study Forge and try a saved note or file.</p>
      <p className="muted">Only files already on this device are available offline. Signing in, syncing, and downloading a cloud-only file need internet.</p>

      {supported && <UpdateCheck />}

      <h3>Share to Study Forge on iPhone</h3>
      <p>iPhone web apps don't receive files directly from the Share menu. Use <strong>Share → Save to Files</strong>, then import the file into a class or the Library. Pick <strong>On My iPhone</strong> in Files if you want to keep the copy off iCloud.</p>
      <p><Link className="button primary" to="/import-from-files">Import from Files</Link></p>
      <details>
        <summary>Optional: make a Share to Study Forge shortcut</summary>
        <ol>
          <li>In Apple's Shortcuts app, make a shortcut named <strong>Share to Study Forge</strong>.</li>
          <li>In its Details, turn on <strong>Show in Share Sheet</strong>. Set it to accept <strong>Files</strong>.</li>
          <li>Add the <strong>Save File</strong> action, using <strong>Shortcut Input</strong>. Pick or create a Study Forge folder in Files when prompted.</li>
          <li>Next time, choose <strong>Share → Share to Study Forge</strong>. Then open Study Forge and import from that folder. The shortcut saves the file to Files; it doesn't upload the file or choose your class.</li>
        </ol>
      </details>
    </section>
    <OfflinePacksSection appReady={ready} appSupported={supported} />
    </>
  );
}

/** A way to get the newest version without waiting for the offer at the top of the page. */
function UpdateCheck() {
  const { updateWaiting } = useSyncExternalStore(subscribeOffline, getOfflineState);
  const [phase, setPhase] = useState<'idle' | 'checking' | 'current' | 'failed'>('idle');
  const check = async () => {
    setPhase('checking');
    const result = await checkForUpdate();
    setPhase(result === 'ready' ? 'idle' : result);
  };
  return (
    <>
      <h3>Updates</h3>
      <p role="status" data-testid="update-status">
        {updateWaiting ? 'A new version is ready. Finish any recording first.'
          : phase === 'checking' ? 'Looking for a new version…'
          : phase === 'current' ? 'You have the newest version.'
          : phase === 'failed' ? "Couldn't check. Make sure you're online, then try again."
          : 'Study Forge looks for new versions by itself. You can also check now.'}
      </p>
      <p>
        {updateWaiting
          ? <button className="button primary" type="button" onClick={useNewVersion}>Refresh to the new version</button>
          : <button className="button" type="button" disabled={phase === 'checking'} onClick={() => void check()}>Check for updates</button>}
      </p>
    </>
  );
}
