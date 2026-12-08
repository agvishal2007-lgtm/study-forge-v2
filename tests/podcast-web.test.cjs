const { test } = require('node:test');
const assert = require('node:assert/strict');
const web = () => import('../src/data/podcastWebSearch.ts');

test('fetches ranked plain-text Wikipedia excerpts without cookies or private app context', async (t) => {
  const { searchPodcastWeb } = await web();
  const controller = new AbortController();
  const fetchMock = t.mock.method(globalThis, 'fetch', async (endpoint, options) => {
    assert.equal(endpoint.origin, 'https://en.wikipedia.org');
    assert.equal(endpoint.pathname, '/w/api.php');
    assert.equal(endpoint.searchParams.get('gsrsearch'), 'how do leaves make sugar? & light');
    assert.equal(endpoint.searchParams.get('origin'), '*');
    assert.equal(endpoint.searchParams.get('exintro'), '1');
    assert.equal(endpoint.searchParams.get('explaintext'), '1');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.redirect, 'error');
    assert.equal(options.signal, controller.signal);
    return Response.json({ batchcomplete: true, query: { pages: [
      { ns: 0, index: 2, pageid: 112, title: 'Chloroplast', extract: 'Chloroplasts   convert\n light.' },
      { ns: 0, index: 1, pageid: 104, title: 'Photosynthesis', extract: 'Leaves use light.', fullurl: 'javascript:fail()' },
      { ns: 2, index: 3, pageid: 99, title: 'Not an article' },
      { ns: 0, index: 4, pageid: '123', title: 'Not a validated article ID' },
    ] } });
  });
  assert.deepEqual(await searchPodcastWeb('  how do leaves make sugar?  &\nlight ', controller.signal), [
    { title: 'Photosynthesis', url: 'https://en.wikipedia.org/?curid=104', excerpt: 'Leaves use light.' },
    { title: 'Chloroplast', url: 'https://en.wikipedia.org/?curid=112', excerpt: 'Chloroplasts convert light.' },
  ]);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test('returns no hits for empty results; rejects HTTP and API errors with usable guidance', async (t) => {
  const { searchPodcastWeb } = await web();
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => Response.json({ batchcomplete: true }));
  assert.deepEqual(await searchPodcastWeb('  \u0000 ...  '), []);
  assert.equal(fetchMock.mock.callCount(), 0);
  assert.deepEqual(await searchPodcastWeb('qqxx99 nonterm'), []);
  fetchMock.mock.mockImplementationOnce(async () => new Response('', { status: 429 }));
  await assert.rejects(searchPodcastWeb('leaves'), /Try again or open the broader web search/);
  fetchMock.mock.mockImplementationOnce(async () => Response.json({ error: { code: 'maxlag' } }));
  await assert.rejects(searchPodcastWeb('leaves'), /Wikipedia search is unavailable/);
});

test('lets the caller abort without mistaking the abort for a service failure', async (t) => {
  const { searchPodcastWeb } = await web();
  const controller = new AbortController();
  t.mock.method(globalThis, 'fetch', async (_endpoint, { signal }) => {
    signal.throwIfAborted();
  });
  controller.abort();
  await assert.rejects(searchPodcastWeb('leaves', controller.signal), { name: 'AbortError' });
});

test('prepares a fixed-destination, bounded search link without sending a request', async (t) => {
  const { podcastBroaderWebUrl } = await web();
  const fetchMock = t.mock.method(globalThis, 'fetch');
  const url = new URL(podcastBroaderWebUrl('https://evil.invalid/?q= something\n &u=2'));
  assert.equal(url.origin, 'https://www.google.com');
  assert.deepEqual([...url.searchParams], [['q', 'https://evil.invalid/?q= something &u=2']]);
  const bounded = new URL(podcastBroaderWebUrl('🌱'.repeat(500))).searchParams.get('q');
  assert.equal(Array.from(bounded).length, 250);
  assert.equal(fetchMock.mock.callCount(), 0);
});
