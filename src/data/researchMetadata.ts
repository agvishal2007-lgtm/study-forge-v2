import { researchSourceUrl } from './researchSourceRules';
import { categorize } from './linkRules';
import { isValidDate } from './plannerRules';

const LIMIT = 256 * 1024;
export interface ResearchMetadata {
  title: string;
  authors: string;
  publication: string;
  site: string;
}

/** Only an explicitly requested public article, with no cookies, queries or redirects. */
export async function readResearchMetadata(input: string, signal: AbortSignal): Promise<ResearchMetadata> {
  const clean = researchSourceUrl(input);
  if (!clean) throw new Error('Enter an HTTPS page link, then try again.');
  const url = new URL(clean);
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const category = categorize(url.href);
  if (category === 'portal' || category === 'cloud' || /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
      /(?:^|\.)(?:localhost|local|internal|lan|home\.arpa)$/.test(host)) {
    throw new Error('For school portals or private documents, copy the details into the fields yourself.');
  }
  url.search = '';
  url.hash = '';
  let response: Response;
  try {
    response = await fetch(url.href, { mode: 'cors', redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', signal });
  } catch {
    throw new Error('This page couldn’t be read. You can still enter its author, title, and date yourself.');
  }
  if (!response.ok || !response.body || !/^text\/html\b/i.test(response.headers.get('content-type') ?? '')) {
    throw new Error('This link did not return a readable public web page. You can still enter its details yourself.');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let body = '';
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      size += result.value.byteLength;
      body += decoder.decode(result.value, { stream: true });
      // Most metadata is in <head>. Stop before reading the article itself wherever possible.
      if (/<\/head\s*>/i.test(body)) { await reader.cancel(); break; }
      if (size > LIMIT) {
        await reader.cancel();
        throw new Error('This page is too large to read here. You can still enter its details yourself.');
      }
    }
  } finally { reader.releaseLock(); }
  if (signal.aborted) throw new Error('Reading the page was cancelled.');
  body = (body + decoder.decode()).slice(0, LIMIT);
  // Template descendants are inert; no fetched node, style, image, or script is mounted.
  const template = document.createElement('template');
  template.innerHTML = body;
  const metas = [...template.content.querySelectorAll('meta[name][content],meta[property][content]')];
  const cleanText = (value: string) => value.replace(/\s+/g, ' ').trim().slice(0, 300);
  const values = (...names: string[]) => {
    for (const name of names) {
      const found = metas.filter((node) => (node.getAttribute('name') ?? node.getAttribute('property'))?.toLowerCase() === name)
        .map((node) => cleanText(node.getAttribute('content') ?? '')).filter(Boolean);
      if (found.length) return [...new Set(found)].slice(0, 20);
    }
    return [];
  };
  const publication = (values('citation_publication_date', 'article:published_time', 'dc.date.issued')[0] ?? '').match(/^\d{4}(?:-\d{2}(?:-\d{2})?)?(?=$|T)/)?.[0] ?? '';
  const exactDate = publication.length === 4 ? publication + '-01-01' : publication.length === 7 ? publication + '-01' : publication;
  return {
    title: values('citation_title', 'og:title', 'dc.title')[0] ?? cleanText(template.content.querySelector('title')?.textContent ?? ''),
    authors: values('citation_author', 'author', 'dc.creator').join('\n'),
    publication: isValidDate(exactDate) ? publication : '',
    site: values('og:site_name')[0] ?? '',
  };
}
