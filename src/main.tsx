import '@fontsource-variable/figtree/wght.css';
import { watchDeviceTheme } from './data/theme';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import './styles.css';
import './features/WorkspaceActionPolish.css';
import './features/AppearanceLayout.css';
import './features/PersonalAppearance.css';
import './features/FormEdgeFixes.css';
import './features/PolishFixes.css';
import { App } from './App';
import { getActiveAccount } from './data/account';
import { settleLeftoverLook } from './data/personalLook';
import { startOffline } from './data/offline';
import { cleanUpInterruptedSaves } from './data/store';

// A computer used before each person kept their own look: clear the last student's look once.
if (settleLeftoverLook(Boolean(getActiveAccount()))) location.reload();

startOffline();
void cleanUpInterruptedSaves().catch(() => undefined);

// Syncing only starts for a student who has signed in.
if (getActiveAccount()) void import('./data/sync').then(({ startSync }) => startSync()).catch(() => undefined);

// The stylesheets load without holding back the "Opening Study Forge" message (see vite.config.ts).
const styles = [...document.querySelectorAll<HTMLLinkElement>('link[data-app-styles]')].filter((sheet) => sheet.media === 'print');
const styled = Promise.all(styles.map((sheet) => new Promise<void>((done) => {
  sheet.addEventListener('load', () => done(), { once: true });
  sheet.addEventListener('error', () => done(), { once: true });
})));

void styled.then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
));

watchDeviceTheme();
