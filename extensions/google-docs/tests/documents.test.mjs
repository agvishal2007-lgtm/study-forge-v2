import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getDocId, getGoogleDoc, flattenGoogleDoc, MAX_DRAFT } from '../docs-connect/documents.mjs';
const id = 'Mock_Google_Doc_1';
const para = (...parts) => ({paragraph:{elements:parts.map(content => typeof content === 'string' ? {textRun:{content}} : content)}});
const tab = (content, children = [], extra = {}) => ({documentTab:{body:{content},...extra},childTabs:children});
test('accepts only normal Docs links and strips account selectors, query and fragments', () => {
  assert.equal(getDocId('https://docs.google.com/document/u/1/d/' + id + '/edit?tab=t.123#heading=x'), id);
  for (const link of ['http://docs.google.com/document/d/' + id, 'https://docs.google.com.example.org/document/d/' + id,
    'https://docs.google.com/document/d/e/' + id + '/pub', 'https://docs.google.com:555/document/d/' + id,
    'https://user@docs.google.com/document/d/' + id, 'https://docs.google.com/spreadsheets/d/' + id]) {
    assert.equal(getDocId(link), null, link);
  }
});
test('walks root and child tabs and table cells, merges split runs, and flags skipped material', () => {
  const doc = {tabs:[tab([para('first ', 'draft\n'), para({inlineObjectElement:{}}), {table:{tableRows:[{tableCells:[{content:[para('cell\n')]}]}]}}], [
    tab([para('child\n')], [], {footnotes:{x:{content:[para('footnote')]}}})
  ]),tab([para('second tab')])]};
  assert.deepEqual(flattenGoogleDoc(doc), {text:'first draft\ncell\nchild\nsecond tab',tabsRead:3,skipped:true,supplemental:true});
});
test('does not silently cut a long document or treat an unreadable structure as empty body text', () => {
  assert.throws(() => flattenGoogleDoc({body:{content:[para('A'.repeat(MAX_DRAFT+1))]}}), /too long/);
  assert.throws(() => flattenGoogleDoc({tabs:[{}]}), /readable text body/);
  assert.deepEqual(flattenGoogleDoc({body:{content:[]}}), {text:'',tabsRead:1,skipped:false,supplemental:false});
});
test('exactly one explicit authorized GET with no cookies, redirects, writes, or wrong-document import', async () => {
  let calls = 0;
  const response = await getGoogleDoc(id, 'opaque-token', async (url, options) => {
    calls++;
    assert.equal(String(url), 'https://docs.googleapis.com/v1/documents/' + id + '?includeTabsContent=true&suggestionsViewMode=PREVIEW_WITHOUT_SUGGESTIONS');
    assert.equal(options.method, 'GET');
    assert.equal(options.headers.Authorization, 'Bearer opaque-token');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    return {ok:true,json:async () => ({documentId:id,body:{content:[para('saved text')]}})};
  });
  assert.equal(response.text,'saved text');
  assert.equal(calls, 1);
  await assert.rejects(() => getGoogleDoc(id, 'token', async () => ({ok:true,json:async () => ({documentId:'other'})})), /different document/);
  await assert.rejects(() => getGoogleDoc(id, 'token', async () => ({status:401})), /expired/);
  await assert.rejects(() => getGoogleDoc(id, 'token', async () => ({status:403})), /denied/);
});

test('explains when the project has not enabled the Docs API', async () => {
  await assert.rejects(() => getGoogleDoc(id, 'token', async () => ({
    status: 403, json: async () => ({ error: { details: [{ reason: 'SERVICE_DISABLED' }] } }),
  })), /Google Docs API is not enabled/);
});
