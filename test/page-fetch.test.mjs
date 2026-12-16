// Asking Barkpark for one page: the settings a site reads from its environment, the query URL it sends, and every
// way the ask fails coming back as findings, never a throw.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  API_VERSION, configFindings, fetchPage, pageIds, pageQueryUrl, siteConfig,
} from '../src/core/page-fetch.js';
import { PAGE_QUERY } from '../src/core/page-shape.js';

const GOOD = siteConfig({ AGILITY_API_URL: 'https://barkpark.example/api/', AGILITY_DATASET: 'production' });
const codes = (findings) => findings.map(({ code, path }) => `${code}@${path}`);
const answer = (status, body) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('settings come from the environment, with the documented version and published when unset', () => {
  assert.deepEqual(GOOD, { apiUrl: 'https://barkpark.example/api/', dataset: 'production', apiVersion: API_VERSION,
    perspective: 'published' });
  assert.deepEqual(siteConfig({ AGILITY_API_URL: ' http://localhost:4000 ', AGILITY_DATASET: 'dev',
    AGILITY_API_VERSION: '2026-01-01', AGILITY_PERSPECTIVE: 'drafts', AGILITY_READ_TOKEN: ' t0k ' }),
  { apiUrl: 'http://localhost:4000', dataset: 'dev', apiVersion: '2026-01-01', perspective: 'drafts', token: 't0k' });
  assert.deepEqual(siteConfig({}), { apiUrl: '', dataset: '', apiVersion: API_VERSION, perspective: 'published' });
  assert.deepEqual(pageIds({ AGILITY_PAGE_IDS: ' home, about ,,home, ' }), ['home', 'about']);
  assert.deepEqual(pageIds({}), []);
});

test('settings that cannot make a query are named, each one', () => {
  assert.deepEqual(configFindings(GOOD, 'home'), []);
  assert.deepEqual(codes(configFindings(siteConfig({}), ' ')),
    ['config@apiUrl', 'config@dataset', 'config@id']);
  for (const apiUrl of ['http://barkpark.example', 'ftp://barkpark.example', 'https://u:p@barkpark.example',
    'https://barkpark.example/?x=1', 'https://barkpark.example/#top', 'barkpark.example'])
    assert.deepEqual(codes(configFindings({ ...GOOD, apiUrl }, 'home')), ['config@apiUrl'], apiUrl);
  for (const apiUrl of ['http://localhost:4000', 'http://127.0.0.1/', 'http://[::1]:3000'])
    assert.deepEqual(configFindings({ ...GOOD, apiUrl }, 'home'), [], apiUrl);
  for (const dataset of ['Prod', '../x', 'a/b', '-x', ''])
    assert.deepEqual(codes(configFindings({ ...GOOD, dataset }, 'home')), ['config@dataset'], dataset);
  assert.deepEqual(codes(configFindings({ ...GOOD, apiVersion: '1', perspective: 'everything' }, 7)),
    ['config@apiVersion', 'config@perspective', 'config@id']);
});

test('the query URL is Barkpark\'s, with PAGE_QUERY, the id as a JSON string and the perspective', () => {
  const url = new URL(pageQueryUrl(GOOD, 'home "x"&y'));
  assert.equal(url.origin + url.pathname, `https://barkpark.example/api/v${API_VERSION}/data/query/production`);
  assert.equal(url.searchParams.get('query'), PAGE_QUERY);
  assert.equal(url.searchParams.get('$id'), JSON.stringify('home "x"&y'));
  assert.equal(url.searchParams.get('perspective'), 'published');
  assert.deepEqual([...url.searchParams.keys()], ['query', '$id', 'perspective']);
});

test('a page answer comes back as it is, null included, and the token only as a header', async () => {
  const seen = [];
  const fetch = async (url, init) => (seen.push([url, init]), answer(200, { query: 'q', result: { id: 'home' } })());
  assert.deepEqual(await fetchPage(GOOD, 'home', { fetch }), { status: 200, page: { id: 'home' }, findings: [] });
  assert.deepEqual(seen[0], [pageQueryUrl(GOOD, 'home'), { headers: { accept: 'application/json' } }]);
  await fetchPage({ ...GOOD, token: 'secret' }, 'home', { fetch });
  assert.equal(seen[1][1].headers.authorization, 'Bearer secret');
  assert.equal(seen[1][0].includes('secret'), false, 'the token is never in the URL');
  assert.deepEqual(await fetchPage(GOOD, 'gone', { fetch: answer(200, { result: null }) }),
    { status: 200, page: null, findings: [] });
});

test('every failed ask is a finding with its status, and nothing is fetched with bad settings', async () => {
  let calls = 0;
  const counted = async () => (calls++, answer(200, { result: null })());
  const bad = await fetchPage(siteConfig({}), 'home', { fetch: counted });
  assert.deepEqual([bad.status, calls], [500, 0]);
  const cases = [
    [async () => { throw new Error('offline'); }, 'Barkpark could not be reached'],
    [answer(500, {}), 'Barkpark answered 500'],
    [answer(400, { error: { type: 'queryParseError' } }), 'Barkpark answered 400'],
    [async () => undefined, 'Barkpark answered nothing'],
    [async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('html'); } }),
      'Barkpark did not answer JSON'],
    [answer(200, { query: 'q' }), 'Barkpark answered without a result'],
    [answer(200, null), 'Barkpark answered without a result'],
  ];
  for (const [fetch, message] of cases) {
    const got = await fetchPage(GOOD, 'home', { fetch });
    assert.deepEqual([got.status, got.findings.map((f) => f.message)], [502, [message]]);
  }
});
