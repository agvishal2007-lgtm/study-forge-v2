const { test } = require('node:test');
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const mod = import(pathToFileURL(resolve(__dirname, '../src/data/podcastWebSearch.ts')).href);

test('builds an explicit Google search without app context or a network request', async () => {
  const { podcastGoogleSearchUrl } = await mod;
  const result = new URL(podcastGoogleSearchUrl(' \tphotosynthesis & light\n'));
  assert.equal(result.origin, 'https://www.google.com');
  assert.equal(result.pathname, '/search');
  assert.deepEqual([...result.searchParams], [['q', 'photosynthesis & light -site:wikipedia.org']]);
});

test('empty searches do not produce URLs and special characters cannot add parameters', async () => {
  const { podcastGoogleSearchUrl } = await mod;
  assert.equal(podcastGoogleSearchUrl('  \n '), null);
  assert.equal(podcastGoogleSearchUrl('???'), null);
  const result = new URL(podcastGoogleSearchUrl('a#? = &https://example.com ' + '海'.repeat(200)));
  const terms = result.searchParams.get('q').split(' -site:')[0];
  assert.equal(Array.from(terms).length, 160);
  assert.equal([...result.searchParams].length, 1);
  assert.equal(result.hash, '');
});
