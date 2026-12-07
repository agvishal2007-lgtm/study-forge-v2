import { assignmentSource, MAX_ASSIGNMENT_TEXT } from './assignmentImportRules';
import { categorize } from './linkRules';

const MAX_PAGE_BYTES = 512 * 1024;

/** Read only at the student's explicit request. Never forward login state or use a proxy. */
export async function readPublicAssignment(raw: string, signal: AbortSignal): Promise<string> {
  const source = assignmentSource(raw);
  if (!source) throw new Error('Enter a public HTTPS link, or paste the assignment text below.');
  const host = new URL(source).hostname.toLowerCase().replace(/\.$/, '');
  if (categorize(source) === 'portal' || categorize(source) === 'cloud' ||
    /^(?:\d{1,3}\.){3}\d{1,3}$/.test(host) || /(?:^|\.)(?:local|localhost|internal|lan|home\.arpa)$/.test(host)) {
    throw new Error('For school portals or private documents, copy the assignment text yourself and paste it below.');
  }
  let response: Response;
  try {
    response = await fetch(source, { mode: 'cors', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal });
  } catch {
    throw new Error('This site didn’t let Study Forge read the page. Copy the assignment text and paste it below.');
  }
  const type = response.headers.get('content-type')?.toLowerCase() ?? '';
  if (!response.ok || !response.body || !/^text\/(html|plain)\b/.test(type)) {
    throw new Error('This link didn’t return a readable page. Paste the assignment text below instead.');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_PAGE_BYTES) {
        await reader.cancel();
        throw new Error('The page is too large to read here. Paste the relevant section below.');
      }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
  } finally { reader.releaseLock(); }

  if (type.startsWith('text/plain')) return body.slice(0, MAX_ASSIGNMENT_TEXT);
  // Template contents are inert. Never attach these nodes, attributes, or markup to the page.
  const template = document.createElement('template');
  template.innerHTML = body;
  if (template.content.querySelector('input[type=password]')) {
    throw new Error('This page asks for a login. Open it yourself and paste the assignment text below.');
  }
  template.content.querySelectorAll('script,style,noscript,nav,footer,header,iframe,form,svg,template,[hidden]').forEach((el) => el.remove());
  const main = template.content.querySelector('main, article, [role=main]') ?? template.content;
  const title = main.querySelector('h1')?.textContent?.trim() ?? '';
  const parts: string[] = [];
  for (const el of main.querySelectorAll('h2,h3,p,li,dt,dd,pre')) {
    if (el.parentElement?.closest('p,li,dt,dd,pre')) continue;
    const value = el.textContent?.replace(/\s+/g, ' ').trim();
    if (!value) continue;
    parts.push(/^(rubric|grading criteria|instructions|requirements)$/i.test(value) ? value + ':' : value);
  }
  return [title && 'Title: ' + title, parts.join('\n').trim() || main.textContent?.trim()].filter(Boolean).join('\n').slice(0, MAX_ASSIGNMENT_TEXT);
}
