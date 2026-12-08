export type PodcastWebResult = { title: string; url: string; excerpt: string };

const wikipedia = 'https://en.wikipedia.org';
const resultLimit = 4;

function boundedText(value: unknown, limit: number): string {
  if (typeof value !== 'string') return '';
  const text = value.replace(/[\s\x00-\x1f\x7f]+/gu, ' ').trim();
  const chars = Array.from(text);
  return chars.length > limit ? chars.slice(0, limit).join('').trimEnd() : text;
}

export function podcastBroaderWebUrl(query: string): string {
  const url = new URL('https://www.google.com/search');
  url.searchParams.set('q', boundedText(query, 250));
  return url.toString();
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

/**
 * Search only the query entered in the independent web-search form. Do not pass
 * source material, the title of a private file, or an automatically built query.
 */
export async function searchPodcastWeb(query: string, signal?: AbortSignal): Promise<PodcastWebResult[]> {
  const terms = boundedText(query, 250);
  if (!/[\p{L}\p{N}]/u.test(terms)) return [];

  // https://www.mediawiki.org/wiki/API:Cross-site_requests
  // https://www.mediawiki.org/wiki/Extension:TextExtracts#API
  const endpoint = new URL('/w/api.php', wikipedia);
  endpoint.search = new URLSearchParams({
    action: 'query', origin: '*', format: 'json', formatversion: '2',
    generator: 'search', gsrsearch: terms, gsrnamespace: '0', gsrlimit: String(resultLimit),
    prop: 'extracts', exintro: '1', explaintext: '1', exchars: '360', exlimit: String(resultLimit),
  }).toString();

  const failure = 'Wikipedia search is unavailable right now. Try again or open the broader web search.';
  try {
    const response = await fetch(endpoint, {
      credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store', signal,
    });
    if (!response.ok) throw new Error(failure);
    const data = object(await response.json());
    if (data.error || data.errors || (!data.query && !data.batchcomplete)) throw new Error(failure);
    const pages = object(data.query).pages;
    if (pages === undefined) return [];
    if (!Array.isArray(pages)) throw new Error(failure);

    return pages
      .map(object)
      .filter(page => page.ns === 0 && typeof page.pageid === 'number' && Number.isSafeInteger(page.pageid) && page.pageid > 0)
      .sort((a, b) => (typeof a.index === 'number' ? a.index : Number.MAX_SAFE_INTEGER)
        - (typeof b.index === 'number' ? b.index : Number.MAX_SAFE_INTEGER))
      .slice(0, resultLimit)
      .flatMap(page => {
        const title = boundedText(page.title, 260);
        return title ? [{
          title, url: `${wikipedia}/?curid=${page.pageid}`, excerpt: boundedText(page.extract, 420),
        }] : [];
      });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error(failure);
  }
}
