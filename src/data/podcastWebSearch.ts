/** Prepare a Google search link without sending any text until the user opens it. */
export function podcastGoogleSearchUrl(query: string): string | null {
  const terms = Array.from(query.replace(/[\s\x00-\x1f\x7f]+/gu, ' ').trim()).slice(0, 160).join('');
  if (!/[\p{L}\p{N}]/u.test(terms)) return null;
  const url = new URL('https://www.google.com/search');
  url.searchParams.set('q', terms + ' -site:wikipedia.org');
  return url.href;
}
