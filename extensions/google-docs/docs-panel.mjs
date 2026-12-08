import { getDocId, MAX_DRAFT } from './docs-connect/documents.mjs';

const connector = new URL('https://agvishal2007-lgtm.github.io/study-forge-v2/docs-connect/');
const NAME = 'study-forge-docs-v1';

export function setupDocsPanel(onDraft) {
  const chrome = globalThis.chrome;
  const root = document.getElementById('docs');
  if (!chrome?.runtime?.onConnectExternal || !chrome.windows?.create) return null;
  root.hidden = false;
  const link = document.getElementById('doc-link');
  const connect = document.getElementById('connect-doc');
  const refresh = document.getElementById('refresh-doc');
  const disconnectButton = document.getElementById('disconnect-doc');
  const status = document.getElementById('doc-status');
  let session, port, request, ready = false, pending = false;
  function statusText(text) { status.textContent = text; }
  function controls() {
    connect.disabled = Boolean(session);
    link.disabled = Boolean(session);
    refresh.disabled = !ready || pending;
    disconnectButton.hidden = !session;
  }
  function disconnect(message = '') {
    const activePort = port;
    const windowId = session?.windowId;
    session = port = request = undefined;
    if (activePort) activePort.disconnect();
    if (Number.isInteger(windowId)) void chrome.windows.remove?.(windowId)?.catch(() => {});
    ready = pending = false;
    controls();
    if (message) statusText(message);
    else statusText('');
  }
  chrome.tabs?.query({ active: true, lastFocusedWindow: true }).then(tabs => {
    const id = getDocId(tabs[0]?.url ?? '');
    if (id && !link.value) link.value = 'https://docs.google.com/document/d/' + id + '/edit';
  }).catch(() => {});
  chrome.runtime.onConnectExternal.addListener(incoming => {
    const sender = incoming.sender;
    let allowed = false;
    try {
      const url = new URL(sender?.url);
      allowed = url.origin === connector.origin && url.pathname === connector.pathname && !url.search &&
        Number.isInteger(sender.tab?.id) && (sender.frameId === undefined || sender.frameId === 0);
    } catch { /* Deny unverifiable origins. */ }
    if (!session || !allowed || incoming.name !== NAME || port) { incoming.disconnect(); return; }
    incoming.onMessage.addListener(message => {
      if (!session || (session.tabId !== undefined && sender.tab.id !== session.tabId)) { incoming.disconnect(); return; }
      if (!port) {
        if (message?.kind !== 'hello' || message.nonce !== session.nonce || message.id !== session.id) { incoming.disconnect(); return; }
        if (session.tabId === undefined) session.tabId = sender.tab.id;
        port = incoming;
        statusText('In the connector window, select this same Google Doc.');
        incoming.postMessage({ kind: 'welcome' });
        return;
      }
      if (port !== incoming || message.id !== session.id || message.nonce !== session.nonce) return;
      if (message.kind === 'setup-needed') {
        disconnect('Google Picker is not configured for this test build. No document was read.');
      } else if (message.kind === 'ready') {
        ready = true;
        controls();
        statusText('Document connected. Click Refresh from Google Docs.');
      } else if (message.kind === 'not-ready') {
        ready = pending = false;
        request = undefined;
        controls();
        statusText('Google access is not active. Reauthorize this document in the connector window.');
      } else if (pending && message.request === request && message.kind === 'draft') {
        request = undefined;
        pending = false;
        controls();
        const text = message.text;
        if (typeof text !== 'string' || text.length > MAX_DRAFT || !Number.isSafeInteger(message.tabsRead) || message.tabsRead < 1) {
          statusText('The document response could not be verified. No text was loaded.');
          return;
        }
        onDraft(text, { readFromDocs: true });
        const tab = message.tabsRead === 1 ? '1 tab' : `${message.tabsRead} tabs`;
        const caveat = message.skipped || message.supplemental
          ? ' Text in images, smart chips, footnotes, headers, footers, or generated contents may not be included.' : '';
        statusText(`Refreshed from Google Docs: saved body text from ${tab}.${caveat}`);
      } else if (pending && message.request === request && message.kind === 'failure') {
        request = undefined;
        pending = false;
        controls();
        statusText(typeof message.reason === 'string' ? message.reason.slice(0, 240) : 'Google Docs did not return the draft.');
      }
    });
    incoming.onDisconnect.addListener(() => {
      if (port === incoming) disconnect('Google Docs disconnected. Reconnect to refresh.');
    });
  });
  connect.addEventListener('click', async () => {
    const id = getDocId(link.value.trim());
    if (!id) { statusText('Open a Google Doc first or paste its normal edit link.'); return; }
    const nonce = crypto.randomUUID();
    session = { id, nonce };
    controls();
    const url = new URL(connector.href);
    url.hash = new URLSearchParams({ id, nonce, extension: chrome.runtime.id }).toString();
    statusText('Opening Google Docs connector…');
    try {
      const popup = await chrome.windows.create({ url: url.href, type: 'popup', width: 570, height: 700 });
      if (session?.nonce === nonce) {
        const tabId = popup.tabs?.[0]?.id;
        if (!Number.isInteger(tabId) || (session.tabId !== undefined && session.tabId !== tabId)) {
          disconnect('Chrome could not verify the connector window. No document was read.');
          if (Number.isInteger(popup.id)) void chrome.windows.remove?.(popup.id)?.catch(() => {});
          return;
        }
        session.tabId = tabId;
        session.windowId = popup.id;
        if (popup.id !== undefined) {
          const closed = windowId => {
            if (popup.id !== windowId) return;
            chrome.windows.onRemoved.removeListener(closed);
            if (session?.nonce === nonce) disconnect('The connector window closed. Reconnect to refresh.');
          };
          chrome.windows.onRemoved.addListener(closed);
        }
        setTimeout(() => {
          if (session?.nonce === nonce && !port) disconnect('The Study Forge connector did not respond. Refresh Study Forge and try again.');
        }, 15000);
      } else if (Number.isInteger(popup.id)) {
        void chrome.windows.remove?.(popup.id)?.catch(() => {});
      }
    } catch { disconnect('Chrome could not open the connector.'); }
  });
  refresh.addEventListener('click', () => {
    if (!port || !ready || pending) return;
    request = crypto.randomUUID();
    const active = request;
    pending = true;
    controls();
    onDraft('');
    statusText('Reading the latest saved draft from Google Docs…');
    try { port.postMessage({ kind:'refresh', nonce:session.nonce, id:session.id, request }); }
    catch { disconnect('The connector stopped responding. Reconnect to refresh.'); }
    setTimeout(() => {
      if (request !== active) return;
      request = undefined; pending = false; controls();
      statusText('Refresh timed out. Try again.');
    }, 23000);
  });
  disconnectButton.addEventListener('click', () => {
    disconnect('Google Docs disconnected and the loaded draft was cleared.');
    onDraft('');
  });
  return { disconnect, clearSource: () => {
    if (!ready) return;
    // Editing the local snapshot invalidates the Google-saved label and can cancel an incoming refresh.
    request = undefined;
    pending = false;
    controls();
    statusText('Edited snapshot. Refresh again to use the latest saved Google Doc.');
  } };
}
