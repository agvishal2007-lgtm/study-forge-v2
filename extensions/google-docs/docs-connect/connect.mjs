import { DRIVE_FILE, getGoogleDoc, isDocId } from './documents.mjs';
import { pickerConfig } from './config.mjs';

const panelName = 'study-forge-docs-v1';
const fileType = 'application/vnd.google-apps.document';
const args = new URLSearchParams(location.hash.slice(1));
const id = args.get('id');
const nonce = args.get('nonce');
const extension = args.get('extension');
history.replaceState(null, '', location.pathname);
const select = document.getElementById('select');
const status = document.getElementById('status');
let port, access, pickerLoaded, welcomed = false, busy = false;
const note = message => { status.textContent = message; };
const send = (kind, extra = {}) => port?.postMessage({ kind, id, nonce, ...extra });
const configured = /^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/u.test(pickerConfig.clientId)
  && /^[A-Za-z0-9_-]{15,100}$/u.test(pickerConfig.apiKey) && /^\d+$/u.test(pickerConfig.projectNumber);

if (!isDocId(id) || !/^[a-f0-9-]{36}$/u.test(nonce ?? '') || !/^[a-p]{32}$/u.test(extension ?? '') || !globalThis.chrome?.runtime?.connect) {
  note('Open this window from the Study Forge extension.');
} else {
  try {
    port = chrome.runtime.connect(extension, { name: panelName });
    port.onMessage.addListener(message => {
      if (message?.kind === 'welcome') {
        welcomed = true;
        if (!configured) {
          note('The developer must add the Google Picker test configuration before this can access a document.');
          send('setup-needed');
        }
        else void preparePicker();
      } else if (message?.kind === 'refresh' && message.nonce === nonce && message.id === id && /^[a-f0-9-]{36}$/u.test(message.request ?? '')) {
        void refresh(message.request);
      }
    });
    port.onDisconnect.addListener(() => {
      port = access = undefined; welcomed = false; select.disabled = true;
      note('This session ended. Reconnect from the extension.');
    });
    send('hello');
  } catch { note('Chrome did not allow this connector. Reopen it from the extension.'); }
}

function officialScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
}
let started = false;
async function preparePicker() {
  if (started) return;
  started = true;
  note('Loading the Google document picker…');
  try {
    await Promise.all([
      officialScript('https://accounts.google.com/gsi/client'),
      officialScript('https://apis.google.com/js/api.js'),
    ]);
    if (welcomed && window.gapi?.load) loadPicker();
    else if (welcomed) note('Google Picker did not load. Reopen the connector.');
  } catch {
    if (welcomed) note('Google Picker did not load. Check your connection and reopen the connector.');
  }
}
function loadPicker() {
  if (pickerLoaded || !welcomed) return;
  window.gapi.load('picker', {
    callback: () => {
      pickerLoaded = true;
      select.disabled = !welcomed;
      if (welcomed) note('Click to authorize and choose one Google Doc.');
    },
    onerror: () => note('Google Picker did not load. Reopen the connector.'),
    timeout: 12000,
    ontimeout: () => note('Google Picker timed out. Reopen the connector.'),
  });
}
function resetSelection(message) {
  access = undefined;
  if (port) send('not-ready');
  select.disabled = !welcomed;
  note(message);
}

select.addEventListener('click', () => {
  if (!welcomed || !configured || !pickerLoaded || !window.google?.accounts?.oauth2) {
    note('Google sign-in is not ready. Wait a moment and try again.');
    return;
  }
  select.disabled = true;
  access = undefined;
  send('not-ready');
  try {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: pickerConfig.clientId,
      scope: DRIVE_FILE,
      include_granted_scopes: false,
      error_callback: () => resetSelection('Google authorization was interrupted. Try again.'),
      callback: response => {
        if (!welcomed) return;
        if (response.error || !response.access_token || response.scope?.trim() !== DRIVE_FILE ||
          !Number.isFinite(Number(response.expires_in))) {
          resetSelection('Google did not grant the per-file access needed for this document.');
          return;
        }
        const token = response.access_token;
        const expires = Date.now() + Math.max(0, Number(response.expires_in) - 30) * 1000;
        try {
          const picker = window.google.picker;
          const view = new picker.DocsView(picker.ViewId.DOCS).setIncludeFolders(false).setMimeTypes(fileType).setMode(picker.DocsViewMode.LIST);
          new picker.PickerBuilder()
            .setAppId(pickerConfig.projectNumber)
            .setDeveloperKey(pickerConfig.apiKey)
            .setOAuthToken(token)
            .setOrigin(location.origin)
            .addView(view)
            .setSelectableMimeTypes(fileType)
            .setMaxItems(1)
            .setCallback(data => {
              if (!welcomed) return;
              if (data.action === picker.Action.CANCEL) resetSelection('No document was connected.');
              else if (data.action === picker.Action.PICKED) {
                if (data.docs?.length !== 1 || data.docs[0]?.id !== id || expires <= Date.now()) {
                  resetSelection('That is not the same Doc or access expired. Choose the Doc shown in the side panel.');
                  return;
                }
                access = { token, expires };
                select.disabled = false;
                note('Connected. Leave this connector window open and return to the side panel.');
                send('ready');
              }
            }).build().setVisible(true);
        } catch { resetSelection('Google Picker could not open. Check the Google project configuration.'); }
      },
    });
    client.requestAccessToken({ prompt: 'consent select_account' });
  } catch { resetSelection('Google authorization could not start. Try again.'); }
});
async function refresh(request) {
  if (busy || !port) return;
  const authorization = access;
  if (!authorization || Date.now() >= authorization.expires) {
    send('failure', { request, reason: 'Google access expired. Choose the same document again.' });
    resetSelection('Access expired. Choose this document again.');
    return;
  }
  busy = true;
  try {
    const draft = await getGoogleDoc(id, authorization.token);
    if (port && access === authorization) send('draft', { request, ...draft });
  } catch (error) {
    if (port && access === authorization) {
      const reason = error instanceof Error && /^Google |^The saved|^This document|^Connect a valid/.test(error.message)
        ? error.message : 'Google Docs did not return the document. Try refreshing again.';
      send('failure', { request, reason });
      if (reason.includes('expired')) resetSelection('Access expired. Choose this document again.');
    }
  } finally { busy = false; }
}
