import { useEffect } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { StudyToolsSection } from './StudyToolsSection';
import { TrashKeepSection } from './TrashKeepSection';
import { useState, type ReactElement } from 'react';
import { SchoolConnectionsSettings } from '../components/ClassroomOffer';
import { AccountSection } from './AccountSection';
import { AppearanceSection } from './AppearanceSection';
import { BackupSection } from './BackupSection';
import { OfflineSection } from './OfflineSection';
import { formatBytes } from '../data/format';
import { allowsAccounts, useSchool } from '../data/schoolLevel';
import { getActiveAccount } from '../data/account';
import { getStorageStatus, requestKeepFiles } from '../data/store';
import { useLive } from '../data/useLive';
import { PermissionsSection } from './PermissionsSection';
import { RemindersSection } from './RemindersSection';
import { SchoolSection } from './SchoolSection';
import { TasksSection } from './TasksSection';
import { SETTINGS_CATEGORIES, categoryBySlug, settingsSlug } from '../data/settingsMap';
import { FocusSoundsSection } from './FocusSoundsSection';

function StorageSection() {
  const canSync = allowsAccounts(useSchool().level);
  const [asked, setAsked] = useState(false);
  const { data } = useLive(getStorageStatus, [asked]);
  return (
    <>
      <TrashKeepSection />

      <section aria-labelledby="storage-heading">
        <h2 id="storage-heading">Storage on this device</h2>
        <p>{!canSync ? 'Everything is kept in this browser on this device.' : getActiveAccount()
          ? 'Everything is kept in this browser on this device, and syncs to your account. Files and recordings sync too once you turn on Google Drive syncing in Account and sync.'
          : 'Everything is kept only in this browser on this device. Log in to sync it to your other devices.'}</p>
        <p>Clearing this browser's site data or losing this device removes anything that isn't synced, so create a backup regularly.</p>
        {data?.usage != null && data.quota != null && (
          <p>Using {formatBytes(data.usage)} of about {formatBytes(data.quota)} that this browser allows.</p>
        )}
        {data?.persisted === true && <p>This browser has agreed to keep your files when the device runs low on space.</p>}
        {data?.persisted === false && (
          <>
            <p>This browser may clear your files if the device runs low on space.</p>
            <button className="button" onClick={async () => { await requestKeepFiles(); setAsked(true); }}>Ask to keep my files</button>
            {asked && <p className="muted">The browser didn't agree yet. It may need you to use the site more or install it.</p>}
          </>
        )}
      </section>
    </>
  );
}

/** The settings themselves, by category. One place decides what belongs where. */
const SECTIONS: Record<string, () => ReactElement> = {
  school: () => <SchoolSection />,
  appearance: () => <AppearanceSection />,
  tasks: () => <TasksSection />,
  sounds: () => <FocusSoundsSection />,
  tools: () => <StudyToolsSection />,
  notifications: () => <><RemindersSection /><PermissionsSection /></>,
  install: () => <OfflineSection />,
  account: () => <><AccountSection /><SchoolConnectionsSettings /></>,
  storage: () => <><BackupSection /><StorageSection /></>,
};

/**
 * Settings, grouped so a student can find one thing without reading all of it. It opens on a short
 * list of categories, each saying what's inside. Everything on one page is about twenty phone
 * screens, so that's there for anyone who'd rather scroll but is no longer what opens first.
 */
export function SettingsPage() {
  const { category: slug } = useParams();
  /*
   * A link that names a section goes to that section, not to the top of a long page.
   *
   * Settings is long enough on a phone that landing at the top and scrolling for the thing you
   * tapped is its own small chore — the owner hit exactly this coming from Trash. The section is
   * also focused, so a keyboard or a screen reader lands there too rather than being told nothing
   * moved. Scrolled without animation on purpose: arriving somewhere should be instant, and a
   * student who has asked for a particular setting does not need to watch the journey.
   */
  const [params] = useSearchParams();
  const go = params.get('go');
  const chosen = categoryBySlug(settingsSlug(slug, go));
  // A link to one setting, or a category that's gone, still has to land on something real.
  const everything = !chosen && (Boolean(slug) || Boolean(go));
  const showing = chosen ? [chosen] : everything ? SETTINGS_CATEGORIES : [];
  useEffect(() => {
    if (!go) return;
    const target = document.getElementById(go);
    if (!target) return;
    target.scrollIntoView({ block: 'start', behavior: 'auto' });
    (target as HTMLElement).focus({ preventScroll: true });
  }, [go, chosen]);

  return (
    <div className="page settings-page">
      <header className="workspace-page-head">
        <div><span className="workspace-eyebrow">Preferences</span><h1>Settings</h1>
          <p className="muted">{chosen?.blurb || (everything ? 'Every setting on one page.' : 'Choose what you want to change.')}</p></div>
      </header>
      {chosen || everything ? <nav className="settings-nav" aria-label="Settings categories">
        <Link to="/settings">All categories</Link>
        {SETTINGS_CATEGORIES.map((item) => (
          <Link key={item.slug} to={`/settings/${item.slug}`} className={item === chosen ? 'active' : undefined} aria-current={item === chosen ? 'page' : undefined}>{item.title}</Link>
        ))}
      </nav> : <>
        <nav aria-label="Settings categories">
          <ul className="settings-index" role="list">
            {SETTINGS_CATEGORIES.map((item) => (
              <li key={item.slug}><Link to={`/settings/${item.slug}`}><strong>{item.title}</strong><span className="muted small">{item.blurb}</span></Link></li>
            ))}
          </ul>
        </nav>
        <p className="settings-everything"><Link className="button" to="/settings/all">Show every setting on one page</Link></p>
      </>}
      {showing.map((item) => (
        <div key={item.slug} className="settings-category" data-category={item.slug}>
          {!chosen && item.grouped && <h2 className="settings-category-title">{item.title}</h2>}
          {SECTIONS[item.slug]()}
        </div>
      ))}
      {/*
        * Help lives in one place: the ? button in the top bar, at every screen size. It was briefly
        * here as well, when that button had been moved out to make room, and the owner asked for
        * both copies to go once it came back. Two routes to the same two choices is how a student
        * ends up unsure which is the real one.
        */}
      <p className="muted settings-legal">
        <Link to="/terms">Terms of Use</Link> · <Link to="/privacy">Privacy Policy</Link></p>
    </div>
  );
}
