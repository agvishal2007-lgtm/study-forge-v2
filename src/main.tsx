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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
);

watchDeviceTheme();
