export const MAX_DRAFT = 200000;
export const DRIVE_FILE = 'https://www.googleapis.com/auth/drive.file';
export const isDocId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{10,180}$/u.test(id);

export function getDocId(link) {
  try {
    const url = new URL(link);
    if (url.origin !== 'https://docs.google.com' || url.username || url.password) return null;
    const id = /^\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]+)(?:\/(?:edit|view|preview))?\/?$/u.exec(url.pathname)?.[1];
    return isDocId(id) ? id : null;
  } catch { return null; }
}

export function flattenGoogleDoc(document) {
  let skipped = false, supplemental = false, tabsRead = 0, size = 0;
  const sections = [];
  const add = text => {
    size += text.length + 1;
    if (size > MAX_DRAFT) throw new Error('This document is too long to review without cutting it off.');
    sections.push(text);
  };
  function body(nodes = [], depth = 0) {
    if (depth > 35 || !Array.isArray(nodes)) throw new Error('This document structure could not be read safely.');
    for (const item of nodes) {
      if (item.paragraph) {
        let paragraph = '';
        for (const part of item.paragraph.elements ?? []) {
          if (typeof part.textRun?.content === 'string') paragraph += part.textRun.content;
          else skipped = true;
        }
        if (paragraph.trim()) add(paragraph.trimEnd());
      } else if (item.table) {
        for (const row of item.table.tableRows ?? []) for (const cell of row.tableCells ?? []) body(cell.content, depth + 1);
      } else if (item.tableOfContents || item.sectionBreak) {
        // Generated table-of-contents text and layout breaks don't count toward draft prose.
        if (item.tableOfContents) supplemental = true;
      } else {
        skipped = true;
      }
    }
  }
  function readTab(content, depth = 0) {
    if (depth > 35) throw new Error('This document has too many nested tabs.');
    if (content.documentTab?.body?.content) {
      tabsRead++;
      const tab = content.documentTab;
      body(tab.body.content);
      for (const kind of ['footnotes', 'headers', 'footers']) {
        if (Object.keys(tab[kind] ?? {}).length) supplemental = true;
      }
    } else {
      skipped = true;
    }
    for (const child of content.childTabs ?? []) readTab(child, depth + 1);
  }
  if (Array.isArray(document.tabs) && document.tabs.length) {
    for (const tab of document.tabs) readTab(tab);
  } else if (document.body?.content) {
    readTab({ documentTab: document });
  }
  if (!tabsRead) throw new Error('The saved document did not contain a readable text body.');
  return { text: sections.join('\n').trim(), tabsRead, skipped, supplemental };
}

export async function getGoogleDoc(id, token, fetcher = fetch) {
  if (!isDocId(id) || typeof token !== 'string' || !token || /[\r\n]/u.test(token)) throw new Error('Connect a valid Google Doc first.');
  const url = new URL('https://docs.googleapis.com/v1/documents/' + id);
  url.searchParams.set('includeTabsContent', 'true');
  url.searchParams.set('suggestionsViewMode', 'PREVIEW_WITHOUT_SUGGESTIONS');
  const response = await fetcher(url, {
    method: 'GET',
    headers: { Authorization: 'Bearer ' + token },
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
  });
  if (response.status === 401) throw new Error('Google access expired. Reconnect the selected document.');
  if (response.status === 403) {
    let failure;
    try { failure = await response.json(); } catch { /* Use the fixed generic message. */ }
    const details = Array.isArray(failure?.error?.details) ? failure.error.details : [];
    if (details.some(detail => detail?.reason === 'SERVICE_DISABLED')) {
      throw new Error('Google Docs API is not enabled for the Study Forge project.');
    }
    if (details.some(detail => detail?.reason === 'ACCESS_TOKEN_SCOPE_INSUFFICIENT')) {
      throw new Error('Google did not grant permission to read this document. Reconnect and choose the same Doc.');
    }
  }
  if (response.status === 403 || response.status === 404) throw new Error('Google denied access to that document. Check the selected account and document permissions.');
  if (!response.ok) throw new Error('Google Docs could not return the saved text. Try refreshing again.');
  const document = await response.json();
  if (document.documentId !== id) throw new Error('Google returned a different document.');
  return flattenGoogleDoc(document);
}
