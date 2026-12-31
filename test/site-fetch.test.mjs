// The site read from Barkpark (docs/SITE.md): SITE_QUERY run by a real GROQ evaluator over stored `site` documents in
// each perspective, and fetchSite against a stand-in Barkpark that answers it the same way. Synthetic data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchSite, SITE_QUERY, siteQueryUrl } from '../src/core/site-fetch.js';
import { API_VERSION, fetchPage, siteConfig } from '../src/core/page-fetch.js';
import { createM1Page } from '../src/model/m1-page.js';
import { validateSite } from '../src/model/site.js';
import { runQuery } from '../scripts/lib/dev-query.mjs';

const ENV = { AGILITY_API_URL: 'https://barkpark.example/api', AGILITY_DATASET: 'production' };
const CONFIG = siteConfig(ENV);
const codes = (findings) => findings.map(({ code, path }) => `${code}@${path}`);
const site = (docs, id, perspective) => runQuery(docs, SITE_QUERY, { id }, perspective);

/** A Seam 1 section with its own id. */
function section(id) {
  const out = createM1Page();
  out.id = id;
  return out;
}

/** A stored `site` document, as Barkpark keeps it: array items carry `_key`, page items a `_type`. */
function stored(id = 'main', extra = {}) {
  return {
    _id: id, _type: 'site', _rev: `rev-${id}`, _updatedAt: '2026-12-01T10:00:00.000Z',
    baseUrl: 'https://site.example',
    globalSections: { header: section('header'), footer: section('footer') },
    pages: [
      { _key: 'p1', _type: 'sitePage', id: 'home', path: '/', title: 'Home' },
      { _key: 'p2', _type: 'sitePage', id: 'about', path: '/about', title: 'About', lastmod: '2026-12-01',
        noindex: true, globals: ['header'], sections: [section('about-body')] },
      { _key: 'p3', _type: 'sitePage', id: 'launch', path: '/launch', title: 'Launch', draft: true, globals: [] },
    ],
    redirects: [{ _key: 'r1', from: '/home', to: '/', status: 301 },
      { _key: 'r2', from: '/about-us', to: '/about', status: 308 }],
    ...extra,
  };
}

/** A stand-in Barkpark: answers GET query URLs over `docs` with groq-js, as the dev server does. */
function barkpark(docs, seen = []) {
  return async (url, init) => {
    seen.push([url, init]);
    const { pathname, searchParams } = new URL(url);
    if (pathname !== `/api/v${API_VERSION}/data/query/production`)
      return { ok: false, status: 404, json: async () => ({}) };
    const params = { id: JSON.parse(searchParams.get('$id')) };
    const result = await runQuery(docs, searchParams.get('query'), params, searchParams.get('perspective'));
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify({ query: 'q', result, ms: 1 })) };
  };
}
const answer = (status, body) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('SITE_QUERY reads a stored site in the site type\'s keys, and validateSite finds nothing in it', async () => {
  const result = await site([stored()], 'main');
  assert.deepEqual(validateSite(result), []);
  assert.deepEqual(Object.keys(result), ['type', 'id', 'baseUrl', 'pages', 'globalSections', 'redirects']);
  assert.deepEqual(result, {
    type: 'site', id: 'main', baseUrl: 'https://site.example',
    pages: [
      { id: 'home', path: '/', title: 'Home' },
      { id: 'about', path: '/about', title: 'About', noindex: true, lastmod: '2026-12-01',
        sections: [section('about-body')], globals: ['header'] },
      { id: 'launch', path: '/launch', title: 'Launch', draft: true, globals: [] },
    ],
    globalSections: { header: section('header'), footer: section('footer') },
    redirects: [{ from: '/home', to: '/', status: 301 }, { from: '/about-us', to: '/about', status: 308 }],
  });
  assert.equal(JSON.stringify(await site([stored()], 'main')), JSON.stringify(result), 'same documents, same bytes');
});

test('a key the document leaves out or stores as null is absent, never null, so the smallest site holds', async () => {
  const bare = { _id: 'main', _type: 'site', baseUrl: 'https://site.example',
    pages: [{ id: 'home', path: '/', title: 'Home', draft: null, noindex: null, lastmod: null, sections: null }] };
  const result = await site([bare], 'main');
  assert.deepEqual(result, { type: 'site', id: 'main', baseUrl: 'https://site.example',
    pages: [{ id: 'home', path: '/', title: 'Home' }] });
  assert.deepEqual(validateSite(result), []);
  const globalSections = { header: section('h'), footer: null, extra: 1 };
  const onlyHeader = await site([{ ...bare, globalSections }], 'main');
  assert.deepEqual(onlyHeader.globalSections, { header: section('h') });
  assert.deepEqual(validateSite(onlyHeader), []);
});

test('only a site document answers, and drafts follow Barkpark\'s perspectives', async () => {
  const live = stored();
  const draft = stored('drafts.main', { baseUrl: 'https://next.site.example' });
  assert.equal(await site([{ ...live, _type: 'page' }], 'main'), null, 'another type with the id is no site');
  assert.equal(await site([live], 'other'), null);
  assert.equal(await site([draft], 'main'), null, 'a never-published site is not read under published');
  assert.equal((await site([live, draft], 'main', 'published')).baseUrl, 'https://site.example');
  for (const perspective of ['drafts', 'previewDrafts']) {
    const preview = await site([live, draft], 'main', perspective);
    assert.deepEqual([preview.id, preview.baseUrl], ['main', 'https://next.site.example']);
  }
  const raw = await site([live, draft], 'drafts.main', 'raw');
  assert.deepEqual([raw.id, validateSite(raw)], ['drafts.main', []]);
});

test('a stored site that breaks the type comes back as it is, for validateSite to name', async () => {
  const cases = [
    [{ pages: 'all of them' }, ['pages@pages']],
    [{ pages: [] }, ['pages@pages']],
    [{ pages: ['home'] }, ['page@pages.0']],
    [{ baseUrl: 'http://site.example' }, ['base-url@baseUrl']],
    [{ baseUrl: 'https://site.example/' }, ['base-url@baseUrl']],
    [{ redirects: 'none' }, ['redirects@redirects']],
    [{ redirects: [{ from: '/x', to: 'javascript:alert(1)', status: 301 }] }, ['redirect-to@redirects.0.to']],
    [{ redirects: [{ from: '//evil.example', to: '/', status: 301 }] }, ['redirect-from@redirects.0.from']],
    [{ globalSections: [section('h')] }, ['global-sections@globalSections', 'global-ref@pages.1.globals.0']],
    [{ globalSections: { header: section('h'), footer: section('h') } }, ['section-id@pages.0.globals']],
  ];
  for (const [extra, want] of cases) {
    const result = await site([stored('main', extra)], 'main');
    assert.deepEqual(codes(validateSite(result)), want, JSON.stringify(Object.keys(extra)));
  }
});

test('fetchSite reads a site through Barkpark\'s query URL and hands back the copy the site type made', async () => {
  const seen = [];
  const got = await fetchSite('main', { config: { ...CONFIG, token: 'synthetic' }, fetch: barkpark([stored()], seen) });
  assert.deepEqual([got.status, got.findings, validateSite(got.site)], [200, [], []]);
  assert.deepEqual(got.site, await site([stored()], 'main'));
  const [url, init] = seen[0];
  assert.equal(url, siteQueryUrl(CONFIG, 'main'));
  const search = new URL(url).searchParams;
  assert.deepEqual([...search.keys()], ['query', '$id', 'perspective']);
  assert.deepEqual([search.get('query'), search.get('$id'), search.get('perspective')],
    [SITE_QUERY, '"main"', 'published']);
  assert.deepEqual(init, { headers: { accept: 'application/json', authorization: 'Bearer synthetic' } });
  assert.equal(url.includes('synthetic'), false, 'the token is never in the URL');
  const fromEnv = await fetchSite('main', { env: { ...ENV, AGILITY_PERSPECTIVE: 'drafts' },
    fetch: barkpark([stored(), stored('drafts.main', { baseUrl: 'https://next.site.example' })]) });
  assert.equal(fromEnv.site.baseUrl, 'https://next.site.example');
});

test('fetchSite answers 404 for no site and 422 with the site type\'s findings for a broken one', async () => {
  const missing = await fetchSite('elsewhere', { config: CONFIG, fetch: barkpark([stored()]) });
  assert.deepEqual([missing.status, codes(missing.findings)], [404, ['site-missing@']]);
  assert.equal(Object.hasOwn(missing, 'site'), false);
  const draftOnly = await fetchSite('main', { config: CONFIG, fetch: barkpark([stored('drafts.main')]) });
  assert.equal(draftOnly.status, 404);
  const broken = await fetchSite('main', { config: CONFIG, fetch: barkpark([stored('main', { pages: [] })]) });
  assert.deepEqual([broken.status, codes(broken.findings), Object.hasOwn(broken, 'site')],
    [422, ['pages@pages'], false]);
});

test('fetchSite answers 500 and asks nothing when the settings or the id cannot make a query', async () => {
  let calls = 0;
  const counted = async () => (calls++, answer(200, { result: null })());
  const ask = (id, options) => fetchSite(id, { fetch: counted, ...options });
  assert.deepEqual(codes((await ask('main', { env: {} })).findings), ['config@apiUrl', 'config@dataset']);
  assert.deepEqual(codes((await ask('main', {})).findings), ['config@apiUrl', 'config@dataset']);
  for (const id of ['', ' ', '../main', 'a b', 'main?x=1', '.main', 'x'.repeat(129), 7, null, undefined, ['main']]) {
    const got = await ask(id, { config: CONFIG });
    assert.deepEqual([got.status, codes(got.findings)], [500, ['config@id']], String(id));
  }
  for (const apiUrl of ['http://barkpark.example', 'javascript:alert(1)', 'https://u:p@barkpark.example',
    'https://barkpark.example/?x=1', 'file:///etc/hosts', 'barkpark.example'])
    assert.deepEqual(codes((await ask('main', { config: { ...CONFIG, apiUrl } })).findings), ['config@apiUrl'], apiUrl);
  assert.deepEqual(codes((await ask('main', { config: { ...CONFIG, dataset: '../x', perspective: 'everything' } }))
    .findings), ['config@dataset', 'config@perspective']);
  assert.equal(calls, 0);
  assert.equal((await ask('x'.repeat(128), { config: CONFIG })).status, 404, '128 characters is still an id');
});

test('fetchSite answers 502 for every way Barkpark fails to answer, and never throws', async () => {
  const getter = { get result() { throw new Error('ran'); } };
  const trap = new Proxy({}, { getOwnPropertyDescriptor() { throw new Error('trap'); } });
  const cases = [
    [async () => { throw new Error('offline'); }, 'Barkpark could not be reached'],
    ['not a function', 'Barkpark could not be reached'],
    [answer(500, {}), 'Barkpark answered 500'],
    [async () => null, 'Barkpark answered nothing'],
    [async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('html'); } }),
      'Barkpark did not answer JSON'],
    [answer(200, { query: 'q' }), 'Barkpark answered without a result'],
    [answer(200, 'result'), 'Barkpark answered without a result'],
    [answer(200, getter), 'Barkpark answered without a result'],
    [answer(200, trap), 'Barkpark answered without a result'],
  ];
  for (const [fetch, message] of cases) {
    const got = await fetchSite('main', { config: CONFIG, fetch });
    assert.deepEqual([got.status, got.findings.map((f) => f.message)], [502, [message]], message);
  }
});

test('an answer that is not plain data is refused unread: getters, holes, prototype keys, odd options', async () => {
  let ran = 0;
  const shaped = await site([stored()], 'main');
  const good = () => structuredClone(shaped);
  const withGetter = good();
  Object.defineProperty(withGetter.pages[0], 'title', { enumerable: true, get: () => (ran++, 'Home') });
  const holes = good();
  holes.pages = [holes.pages[0], , holes.pages[1]]; // eslint-disable-line no-sparse-arrays
  for (const result of [withGetter, holes, { ...good(), when: new Date(0) }, { ...good(), n: NaN }]) {
    const got = await fetchSite('main', { config: CONFIG, fetch: answer(200, { result }) });
    assert.deepEqual([got.status, got.findings.map((f) => f.code)], [422, ['site-data']]);
  }
  assert.equal(ran, 0, 'no getter in the answer ever runs');

  const polluted = JSON.parse(`{"result": ${JSON.stringify(shaped).replace('"globalSections":{',
    '"globalSections":{"__proto__":{"polluted":true},')}}`);
  const got = await fetchSite('main', { config: CONFIG, fetch: answer(200, polluted) });
  assert.deepEqual([got.status, codes(got.findings)], [422, ['global-slot@globalSections.__proto__']]);
  assert.equal(({}).polluted, undefined, 'no prototype is written');
  const viaGroq = await fetchSite('main', { config: CONFIG,
    fetch: barkpark([stored('main', { globalSections: JSON.parse('{"__proto__": {"header": 1}}'),
      pages: [{ id: 'home', path: '/', title: 'Home' }] })]) });
  assert.deepEqual([viaGroq.status, viaGroq.site.globalSections], [200, {}], 'the query keeps only header and footer');

  const result = good();
  const fine = await fetchSite('main', { config: CONFIG, fetch: answer(200, { result }) });
  assert.equal(fine.status, 200);
  assert.notEqual(fine.site, result, 'the host routes a copy');
  fine.site.pages[0].title = 'changed';
  assert.equal(result.pages[0].title, 'Home');

  const options = { fetch: answer(200, { result: good() }) };
  Object.defineProperty(options, 'config', { enumerable: true, get: () => { ran++; return CONFIG; } });
  for (const odd of [null, 'config', [], options, new Proxy({}, { getOwnPropertyDescriptor() { throw new Error(); } })])
    assert.equal((await fetchSite('main', /** @type {any} */ (odd))).status, 500);
  const config = { ...CONFIG, dataset: 7, perspective: { toString: () => 'published' } };
  Object.defineProperty(config, 'apiUrl', { enumerable: true, get: () => { ran++; return CONFIG.apiUrl; } });
  assert.deepEqual(codes((await fetchSite('main', { config, fetch: options.fetch })).findings),
    ['config@apiUrl', 'config@dataset', 'config@perspective']);
  assert.equal(ran, 0, 'no getter in the options or settings ever runs');
});

test('a response, answer, options, settings or env that throws never makes either loader throw or reject', async () => {
  let calls = 0;
  /** An object whose `key` getter counts its calls, then throws or returns `value`. */
  const counted = (base, key, value) => Object.defineProperty({ ...base }, key, { enumerable: true,
    get: () => { calls++; if (value === undefined) throw new Error(`${key} ran`); return value; } });
  const respond = (response) => async () => response;
  const throwing = new Proxy({}, { get() { throw new Error('get'); },
    getOwnPropertyDescriptor() { throw new Error('trap'); } });
  const json = async () => ({ result: null });
  const cases = [
    [respond(counted({ status: 200, json }, 'ok')), 'Barkpark answered something that is not a response'],
    [respond(counted({ ok: false, json }, 'status')), 'Barkpark answered something that is not a response'],
    [respond(counted({ ok: true, status: 200 }, 'json')), 'Barkpark did not answer JSON'],
    [respond(throwing), 'Barkpark could not be reached'], // awaiting it reads `then`, and the trap throws
    [async () => ({ ok: true, status: 200, json: async () => throwing }), 'Barkpark did not answer JSON'],
  ];
  for (const [fetch, message] of cases) {
    const answers = [await fetchSite('main', { config: CONFIG, fetch }), await fetchPage(CONFIG, 'home', { fetch })];
    for (const got of answers) {
      assert.deepEqual([got.status, got.findings.map((f) => f.message)], [502, [message]], message);
    }
  }
  assert.equal(calls, 6, 'each loader reads only the response getters a real Response has: ok, status, json');

  calls = 0;
  const result = await site([stored()], 'main');
  const answerGetter = counted({ query: 'q' }, 'result', result);
  const fetch = async () => ({ ok: true, status: 200, json: async () => answerGetter });
  assert.equal((await fetchSite('main', { config: CONFIG, fetch })).status, 502);
  assert.equal((await fetchPage(CONFIG, 'home', { fetch })).status, 502);
  const good = answer(200, { result });
  const odd = [
    counted({ config: CONFIG }, 'fetch', good),
    counted({ fetch: good }, 'config', CONFIG),
    counted({ fetch: good }, 'env', ENV),
    { fetch: good, env: counted(ENV, 'AGILITY_API_URL', ENV.AGILITY_API_URL) },
    { fetch: good, config: counted(CONFIG, 'dataset', CONFIG.dataset) },
  ];
  const sites = [], pages = [];
  const pageAsks = [[null, undefined], [CONFIG, null], [counted(CONFIG, 'apiUrl', CONFIG.apiUrl), {}],
    [throwing, {}], [CONFIG, throwing], [{ ...CONFIG, dataset: 7 }, {}]];
  // A `fetch` that reads as unset falls back to the global one, stubbed here so no test reaches the network.
  const global = globalThis.fetch;
  let globalCalls = 0;
  globalThis.fetch = /** @type {any} */ (async () => (globalCalls++, good()));
  try {
    for (const options of odd) sites.push((await fetchSite('main', options)).status);
    for (const [config, options] of pageAsks)
      pages.push((await fetchPage(/** @type {any} */ (config), 'home', /** @type {any} */ (options))).status);
  } finally { globalThis.fetch = global; }
  assert.deepEqual(sites, [200, 500, 500, 500, 500], 'a getter reads as unset');
  assert.deepEqual(pages, [500, 200, 500, 500, 200, 500]);
  assert.equal(globalCalls, 3, 'the getter `fetch`, null options and throwing options use the global fetch');
  assert.equal(calls, 0, 'no getter on the answer, options, settings or env ever runs');
});
