// Both website starters read their site from Barkpark when AGILITY_SITE_ID names one (starters/site-source.mjs,
// docs/SITE.md): fetchSite with the settings pages are read with, against a stand-in Barkpark that answers SITE_QUERY
// and PAGE_QUERY with groq-js over stored documents. Unset, they serve the sample site; set, a site that cannot be read
// is refused with its status, never the sample. Synthetic data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadSitePath } from '../src/canvas/site-render.js';
import { PAGE_QUERY } from '../src/core/page-shape.js';
import { siteConfig } from '../src/core/page-fetch.js';
import { SITE_QUERY } from '../src/core/site-fetch.js';
import { createM1Page } from '../src/model/m1-page.js';
import { runQuery } from '../scripts/lib/dev-query.mjs';
import { liveSiteId, starterSite } from '../starters/site-source.mjs';
import sampleSite from '../starters/site.mjs';

const starter = (path) => new URL(`../starters/${path}`, import.meta.url);
const next = await import(starter('next/lib/agility.mjs').href);
const astro = await import(starter('astro/src/lib/agility.mjs').href);
const STAMP = '2026-12-01T10:00:00.000Z';
const ENV = { AGILITY_API_URL: 'https://barkpark.example', AGILITY_DATASET: 'site' };
const LIVE = { ...ENV, AGILITY_SITE_ID: 'main' };
const rejections = [];
process.on('unhandledRejection', (reason) => rejections.push(reason));

/** A Seam 1 section with its own id and first heading. */
function section(id, heading) {
  const out = createM1Page();
  out.id = id;
  out.blocks[0].heading = heading;
  return out;
}

/** A stored `site` document: home read by PAGE_QUERY, pricing with its own sections, a draft page, one redirect. */
function storedSite(id, { header = 'Live header', extra = [] } = {}) {
  return { _id: id, _type: 'site', _rev: `rev-${id}`, _updatedAt: STAMP, baseUrl: 'https://live.example',
    globalSections: { header: section('live-header', header), footer: section('live-footer', 'Live footer') },
    pages: [
      { _key: 'p1', _type: 'sitePage', id: 'home', path: '/', title: 'Home' },
      { _key: 'p2', _type: 'sitePage', id: 'pricing', path: '/pricing', title: 'Pricing', lastmod: '2026-12-02',
        sections: [section('pricing-body', 'Live pricing')] },
      { _key: 'p3', _type: 'sitePage', id: 'soon', path: '/soon', title: 'Soon', draft: true,
        sections: [section('soon-body', 'Coming soon')] },
      ...extra,
    ],
    redirects: [{ _key: 'r1', from: '/old-pricing', to: '/pricing', status: 301 }] };
}

/** Stored documents: the published site, a draft over it with one more page, and the home page document. */
const documents = () => [storedSite('main'), storedSite('drafts.main', { header: 'Draft header', extra: [
  { _key: 'p4', _type: 'sitePage', id: 'secret', path: '/secret', title: 'Secret',
    sections: [section('secret-body', 'Unpublished plan')] }] }),
{ _id: 'home', _type: 'page', _rev: 'rev-home', _updatedAt: STAMP, sections: [section('home-body', 'Live home')],
  fields: [] }];

/** A stand-in Barkpark: GET /v<version>/data/query/site answered with groq-js, every URL asked kept in `asked`. */
function barkpark(docs = documents(), asked = []) {
  const fetch = async (href) => {
    asked.push(href);
    const url = new URL(href);
    if (url.origin !== 'https://barkpark.example' || !/^\/v[\d-]+\/data\/query\/site$/.test(url.pathname))
      return { ok: false, status: 404, json: async () => ({}) };
    const result = await runQuery(docs, url.searchParams.get('query'), { id: JSON.parse(url.searchParams.get('$id')) },
      url.searchParams.get('perspective'));
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify({ result, ms: 1 })) };
  };
  return Object.assign(fetch, { asked });
}
const asks = (fetch) => fetch.asked.map((href) => {
  const { searchParams } = new URL(href);
  const query = searchParams.get('query');
  return `${query === SITE_QUERY ? 'site' : query === PAGE_QUERY ? 'page' : '?'}:${JSON.parse(searchParams.get('$id'))}`
    + `@${searchParams.get('perspective')}`;
});
const nextPaths = async (env, options) => (await next.staticParams(env, options)).map(({ path }) => path.join('/'));
const astroPaths = async (env, options) => (await astro.staticPaths(env, options)).map(({ params }) => params.path);
const sides = [['Next', next.nextAnswer], ['Astro', astro.astroAnswer]];

test('unset or blank AGILITY_SITE_ID serves the sample site and never asks Barkpark for a site', async () => {
  for (const env of [ENV, { ...ENV, AGILITY_SITE_ID: '' }, { ...ENV, AGILITY_SITE_ID: '  ' }, {}]) {
    const fetch = barkpark();
    assert.equal(liveSiteId(env), '');
    assert.deepEqual(await starterSite(env, { fetch, sample: sampleSite }), { site: sampleSite, from: 'sample' });
    assert.deepEqual(await nextPaths(env, { fetch }), ['', 'about', 'home', 'about-us']);
    assert.deepEqual(await astroPaths(env, { fetch }), [undefined, 'about', 'home', 'about-us']);
    assert.deepEqual(fetch.asked, []);
  }
  const fetch = barkpark();
  for (const [side, answer] of sides) {
    const moved = await answer('/about-us', { env: ENV, fetch });
    assert.deepEqual([moved.status, moved.headers.location], [308, '/about'], side);
    assert.equal((await answer('/pricing', { env: ENV, fetch })).status, 404, side);
  }
  assert.deepEqual(asks(fetch), []);
  const given = { ...sampleSite, baseUrl: 'https://given.example' };
  assert.deepEqual(await starterSite(LIVE, { site: given, sample: sampleSite }), { site: given, from: 'given' });
});

test('AGILITY_SITE_ID set: both starters route the published Barkpark site and read its pages there', async () => {
  for (const [side, answer] of sides) {
    const fetch = barkpark();
    const home = await answer('/', { env: LIVE, fetch });
    assert.deepEqual([home.kind, home.status, home.noindex], ['page', 200, false], side);
    assert.match(home.body, /Live header[\s\S]*<main data-agility-page="home">[\s\S]*Live home[\s\S]*Live footer/);
    assert.deepEqual(asks(fetch), ['site:main@published', 'page:home@published'], side);
    const live = (await starterSite(LIVE, { fetch: barkpark(), sample: sampleSite })).site;
    assert.deepEqual(await answer('/pricing', { env: LIVE, fetch }),
      await loadSitePath(live, '/pricing', { config: siteConfig(LIVE), fetch }), side);
    const moved = await answer('/old-pricing', { env: LIVE, fetch });
    assert.deepEqual([moved.status, moved.headers.location], [301, '/pricing'], side);
    const map = await answer('/sitemap.xml', { env: LIVE, fetch });
    assert.match(map.body, /<loc>https:\/\/live\.example\/pricing<\/loc><lastmod>2026-12-02<\/lastmod>/, side);
    assert.doesNotMatch(map.body, /site\.example|\/soon/, side);
    for (const path of ['/about', '/about-us', '/soon', '/secret'])
      assert.equal((await answer(path, { env: LIVE, fetch })).status, 404, `${side} ${path}`);
  }
  assert.deepEqual(await nextPaths(LIVE, { fetch: barkpark() }), ['', 'pricing', 'old-pricing']);
  assert.deepEqual(await astroPaths(LIVE, { fetch: barkpark() }), [undefined, 'pricing', 'old-pricing']);

  // The framework files, as Next and Astro call them, read the same environment and the global fetch.
  Object.assign(process.env, LIVE);
  globalThis.fetch = barkpark();
  const route = await import(starter('next/app/[[...path]]/route.js').href);
  assert.deepEqual((await route.generateStaticParams()).map(({ path }) => path.join('/')), ['', 'pricing',
    'old-pricing']);
  const pricing = await route.GET(new Request('https://live.example/pricing'),
    { params: Promise.resolve({ path: ['pricing'] }) });
  assert.equal(pricing.status, 200);
  assert.match(await pricing.text(), /<title>Pricing<\/title>[\s\S]*Live header[\s\S]*Live pricing/);
  const { GET } = await import(starter('astro/src/pages/sitemap.xml.js').href);
  assert.match(await (await GET()).text(), /<loc>https:\/\/live\.example\/<\/loc>/);
  for (const name of Object.keys(LIVE)) delete process.env[name];
});

test('a configured site Barkpark cannot give is refused with its status by both starters, not the sample', async () => {
  const offline = Object.assign(async () => { throw new Error('offline'); }, { asked: [] });
  const down = Object.assign(async () => ({ ok: false, status: 503, json: async () => ({}) }), { asked: [] });
  const broken = barkpark([{ ...storedSite('main'), baseUrl: 'http://live.example' }]);
  const cases = [
    [{ ...LIVE, AGILITY_SITE_ID: 'gone' }, barkpark(), 404,
      'Agility site not drawn (404): the top: no site has that id in this perspective.'],
    [LIVE, offline, 502, 'Agility site not drawn (502): the top: Barkpark could not be reached.'],
    [LIVE, down, 502, 'Agility site not drawn (502): the top: Barkpark answered 503.'],
    [LIVE, broken, 422, 'Agility site not drawn (422): baseUrl: baseUrl is an HTTPS origin without a trailing slash.'],
    [{ AGILITY_SITE_ID: 'main' }, barkpark(), 500, 'Agility site not drawn (500): apiUrl: AGILITY_API_URL is an https '
      + 'URL with no query, or http on this machine; dataset: AGILITY_DATASET is lowercase letters, digits, _ and -.'],
    [{ ...LIVE, AGILITY_SITE_ID: 'no spaces' }, barkpark(), 500, 'Agility site not drawn (500): id: a site id is a '
      + 'Barkpark document id: letters, digits, ., _ and -, at most 128.'],
  ];
  for (const [env, fetch, status, message] of cases) {
    for (const [side, answer] of sides) {
      for (const path of ['/', '/about', '/sitemap.xml']) {
        const got = await answer(path, { env, fetch });
        assert.deepEqual([got.kind, got.status, got.body, got.headers], ['refused', status, message,
          { 'content-type': 'text/plain; charset=utf-8' }], `${side} ${path}`);
      }
    }
    await assert.rejects(next.nextResponse('/about', { env, fetch }), { message });
    await assert.rejects(next.staticParams(env, { fetch }), { message });
    await assert.rejects(astro.staticPaths(env, { fetch }), { message });
    const astroRoute = astro.astroResponse(await astro.astroAnswer('/', { env, fetch }));
    assert.equal(astroRoute.status, status);
    assert.equal(fetch.asked.some((href) => new URL(href).searchParams.get('query') === PAGE_QUERY), false);
  }
  assert.deepEqual(rejections, []);
});

test('drafts fail closed: a draft site is read only when AGILITY_PERSPECTIVE asks for a preview', async () => {
  const published = barkpark();
  const home = await next.nextAnswer('/', { env: LIVE, fetch: published });
  assert.match(home.body, /Live header/);
  assert.doesNotMatch(home.body, /Draft header/);
  assert.equal(new URL(published.asked[0]).searchParams.get('perspective'), 'published');

  // A mistyped perspective, or a draft id outside a preview, is refused before Barkpark is asked at all.
  const refusals = [
    [{ ...LIVE, AGILITY_PERSPECTIVE: 'Published' }, 'Agility site not drawn (500): perspective: AGILITY_PERSPECTIVE '
      + 'is one of published, drafts, previewDrafts, raw.'],
    [{ ...LIVE, AGILITY_SITE_ID: 'drafts.main' }, 'Agility site not drawn (500): id: AGILITY_SITE_ID names a draft; '
      + 'a draft site is read only in a drafts preview.'],
  ];
  for (const [env, message] of refusals) {
    const fetch = barkpark();
    for (const [side, answer] of sides) {
      const got = await answer('/secret', { env, fetch });
      assert.deepEqual([got.kind, got.status, got.body], ['refused', 500, message], side);
    }
    await assert.rejects(next.staticParams(env, { fetch }), { message });
    await assert.rejects(astro.staticPaths(env, { fetch }), { message });
    assert.deepEqual(fetch.asked, []);
  }

  // Asked for: the draft lays over the site, its new page and draft pages show. Every page of a previewed site is
  // noindex, the draft site's own new page too, and the preview's sitemap offers none of them.
  const DRAFTS = { ...LIVE, AGILITY_PERSPECTIVE: 'drafts' };
  const unindexed = (page) => [page.kind, page.status, page.noindex, page.headers['x-robots-tag']];
  for (const [side, answer] of sides) {
    const fetch = barkpark();
    const secret = await answer('/secret', { env: DRAFTS, fetch });
    assert.deepEqual(unindexed(secret), ['page', 200, true, 'noindex'], side);
    assert.match(secret.body, /Draft header[\s\S]*Unpublished plan/, side);
    for (const path of ['/soon', '/pricing', '/'])
      assert.deepEqual(unindexed(await answer(path, { env: DRAFTS, fetch })), ['page', 200, true, 'noindex'],
        `${side} ${path}`);
    assert.doesNotMatch((await answer('/sitemap.xml', { env: DRAFTS, fetch })).body, /<url>/, side);
    assert.equal(new URL(fetch.asked[0]).searchParams.get('perspective'), 'drafts');
    const published = await answer('/pricing', { env: LIVE, fetch });
    assert.deepEqual([published.noindex, published.headers['x-robots-tag']], [false, undefined], side);
  }
  Object.assign(process.env, DRAFTS);
  globalThis.fetch = barkpark();
  const route = await import(starter('next/app/[[...path]]/route.js').href);
  const page = await route.GET(new Request('https://live.example/secret'),
    { params: Promise.resolve({ path: ['secret'] }) });
  assert.deepEqual([page.status, page.headers.get('x-robots-tag')], [200, 'noindex']);
  assert.match(await page.text(), /<meta name="robots" content="noindex">[\s\S]*Unpublished plan/);
  for (const name of Object.keys(DRAFTS)) delete process.env[name];
  assert.deepEqual(await nextPaths(DRAFTS, { fetch: barkpark() }), ['', 'pricing', 'soon', 'secret', 'old-pricing']);
  assert.deepEqual(await astroPaths(DRAFTS, { fetch: barkpark() }), [undefined, 'pricing', 'soon', 'secret',
    'old-pricing']);
  const raw = await astro.astroAnswer('/secret', { env: { ...DRAFTS, AGILITY_SITE_ID: 'drafts.main',
    AGILITY_PERSPECTIVE: 'raw' }, fetch: barkpark() });
  assert.deepEqual(unindexed(raw), ['page', 200, true, 'noindex']);
  assert.deepEqual(rejections, []);
});
