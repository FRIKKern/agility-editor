// M4.1's checks on the website starters (./site-ships.mjs runs them): the Next and Astro seams, and the route files
// that need no framework compiler, serve site paths, global sections, redirects and /sitemap.xml as the renderer
// does; a Barkpark site comes through fetchSite from a stand-in that answers SITE_QUERY and PAGE_QUERY with groq-js
// over stored documents, and a draft preview is noindex throughout. Synthetic data only.
import assert from 'node:assert/strict';
import { runQuery } from '../../scripts/lib/dev-query.mjs';
import { HEADER_SAFE, body, judgeSite } from './site-ships.mjs';
import { JUDGE_SITEMAP, landmarks, readSitemap } from './site-pages.mjs';

/** @typedef {import('./site-ships.mjs').Check} Check */

const STAMP = '2026-12-01T10:00:00.000Z';
const ENV = { AGILITY_API_URL: 'https://barkpark.example', AGILITY_DATASET: 'site' };
const LIVE = { ...ENV, AGILITY_SITE_ID: 'main' };
const PREVIEW = { ...LIVE, AGILITY_PERSPECTIVE: 'drafts' };
const PATHS = ['/', '/Zeta', '/about', "/a&b'c", '/bare', '/hidden', '/draft', '/nope', '/old', '/tmp', '/away',
  '/same', '/sitemap.xml', '/old?q=1'];

/** Stored documents: site `main` (home read by PAGE_QUERY, a page with its own sections, a draft) and page `home`.
 * @param {string} [homeId] the id of home's own section */
function documents(homeId = 'home-live') {
  return [{ _id: 'main', _type: 'site', _rev: 'rev-main', _updatedAt: STAMP, baseUrl: 'https://live.example',
    globalSections: { header: body('live-header', 'Live header'), footer: body('live-footer', 'Live footer') },
    pages: [{ _key: 'p1', id: 'home', path: '/', title: 'Home' },
      { _key: 'p2', id: 'about', path: '/about', title: 'About', lastmod: '2026-12-02',
        sections: [body('about-live', 'About')] },
      { _key: 'p3', id: 'soon', path: '/soon', title: 'Soon', draft: true, sections: [body('soon-live', 'Soon')] }],
    redirects: [{ _key: 'r1', from: '/old', to: '/about', status: 308 }] },
  { _id: 'home', _type: 'page', _rev: 'rev-home', _updatedAt: STAMP, sections: [body(homeId, 'Live home')],
    fields: [] }];
}

/** A stand-in Barkpark: its query URL answered with groq-js over `docs`, each URL asked kept in `asked`. */
function barkpark(docs = documents()) {
  /** @type {string[]} */ const asked = [];
  const fetch = async (/** @type {string} */ href) => {
    asked.push(href);
    const url = new URL(href);
    if (url.origin !== ENV.AGILITY_API_URL || !/^\/v[\d-]+\/data\/query\/site$/.test(url.pathname))
      return { ok: false, status: 404, json: async () => ({}) };
    const result = await runQuery(docs, url.searchParams.get('query'),
      { id: JSON.parse(/** @type {string} */ (url.searchParams.get('$id'))) }, url.searchParams.get('perspective'));
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify({ result, ms: 1 })) };
  };
  return Object.assign(fetch, { asked });
}

/** @param {any} m */
const sides = (m) => /** @type {[string, Function][]} */ ([['Next', m.next.nextAnswer],
  ['Astro', m.astro.astroAnswer]]);

/** @type {Check[]} */
export const STARTER_CHECKS = [
  { area: 'starters', name: 'both starters answer every path as the site renderer does', async run(m) {
    for (const path of PATHS) {
      const direct = await m.loadSitePath(judgeSite(), path);
      for (const [name, answer] of sides(m)) {
        assert.deepEqual(await answer(path, { env: {}, site: judgeSite() }), direct, `${name} ${path}`);
      }
    }
  } },
  { area: 'starters', name: 'Next and Astro write pages, redirects, 404s and the sitemap as Responses', async run(m) {
    const options = { env: {}, site: judgeSite() };
    const page = await m.next.nextResponse('/about', options);
    assert.deepEqual([page.status, page.headers.get('content-type'), page.headers.get('content-security-policy'),
      page.headers.get('x-robots-tag')], [200, 'text/html; charset=utf-8', "script-src 'none'", null]);
    const html = await page.text();
    assert.ok(html.startsWith('<!doctype html>') && html.includes('<title>About &amp; us</title>'), 'a document');
    assert.ok(!html.includes('name="robots"'), 'an indexable page has no robots meta');
    assert.deepEqual(landmarks(html), ['header:g-head', 'main:about-body,about-more']);
    const hidden = await m.next.nextResponse('/hidden', options);
    assert.equal(hidden.headers.get('x-robots-tag'), 'noindex');
    assert.ok((await hidden.text()).includes('<meta name="robots" content="noindex">'), 'noindex meta');
    const responses = [['Next', (/** @type {string} */ p) => m.next.nextResponse(p, options)],
      ['Astro', async (/** @type {string} */ p) => m.astro.astroResponse(await m.astro.astroAnswer(p, options))]];
    for (const [name, respond] of /** @type {[string, Function][]} */ (responses)) {
      const moved = await respond('/away');
      assert.deepEqual([moved.status, moved.headers.get('location'), await moved.text()],
        [307, 'https://elsewhere.example/%C3%BC', ''], name);
      assert.match(moved.headers.get('location'), HEADER_SAFE);
      assert.equal((await respond('/nope')).status, 404, name);
      const map = await respond('/sitemap.xml');
      assert.equal(map.headers.get('content-type'), 'application/xml; charset=utf-8', name);
      assert.deepEqual(readSitemap(await map.text()), JUDGE_SITEMAP, name);
    }
  } },
  { area: 'starters', name: 'the route files serve the sample site\'s redirect and /sitemap.xml', async run(m) {
    const get = (/** @type {string[]} */ path) => m.nextRoute.GET(new Request(`https://site.example/${path.join('/')}`),
      { params: Promise.resolve({ path }) });
    const moved = await get(['about-us']);
    assert.deepEqual([moved.status, moved.headers.get('location')], [308, '/about']);
    const xml = await (await get(['sitemap.xml'])).text();
    assert.deepEqual(readSitemap(xml).map((u) => u.loc), ['https://site.example/', 'https://site.example/about']);
    const astro = await m.astroSitemap.GET();
    assert.deepEqual([astro.status, await astro.text()], [200, xml]);
  } },
  { area: 'starters', name: 'static paths list pages and redirects, and each answers as its path', async run(m) {
    const want = ['/Zeta', '/', '/about', "/a&b'c", '/bare', '/hidden', '/old', '/tmp', '/away', '/same'];
    const options = { site: judgeSite() };
    const next = (await m.next.staticParams({}, options)).map((/** @type {any} */ p) => m.next.nextPath(p.path));
    const astro = (await m.astro.staticPaths({}, options))
      .map((/** @type {any} */ p) => m.astro.astroPath(p.params.path));
    for (const [name, paths] of /** @type {[string, string[]][]} */ ([['Next', next], ['Astro', astro]])) {
      assert.equal(paths.length, want.length, name);
      for (const [i, path] of paths.entries()) {
        const got = await m.next.nextAnswer(path, { env: {}, site: judgeSite() });
        const expected = await m.loadSitePath(judgeSite(), want[i]);
        assert.deepEqual([got.kind, got.status, got.body], [expected.kind, expected.status, expected.body], path);
      }
    }
  } },
  { area: 'starters', name: 'a published Barkpark site is fetched and served with its pages and sitemap',
    async run(m) {
      for (const [name, answer] of sides(m)) {
        const fetch = barkpark();
        const home = await answer('/', { env: LIVE, fetch });
        assert.deepEqual([home.kind, home.noindex, home.headers['x-robots-tag']], ['page', false, undefined], name);
        assert.deepEqual(landmarks(home.body), ['header:live-header', 'main:home-live', 'footer:live-footer'], name);
        assert.ok(fetch.asked.some((href) => new URL(href).searchParams.get('query') === m.SITE_QUERY), name);
        assert.ok(fetch.asked.some((href) => new URL(href).searchParams.get('query') === m.PAGE_QUERY), name);
        assert.equal((await answer('/soon', { env: LIVE, fetch })).status, 404, `${name} hides a draft page`);
        const moved = await answer('/old', { env: LIVE, fetch });
        assert.deepEqual([moved.status, moved.headers], [308, { location: '/about' }], name);
        const map = await answer('/sitemap.xml', { env: LIVE, fetch });
        assert.deepEqual(readSitemap(map.body), [{ loc: 'https://live.example/', lastmod: null },
          { loc: 'https://live.example/about', lastmod: '2026-12-02' }], name);
      }
    } },
  { area: 'starters', name: 'a draft preview is noindex on every page and its sitemap is empty', async run(m) {
    for (const [name, answer] of sides(m)) {
      for (const path of ['/', '/about', '/soon']) {
        const page = await answer(path, { env: PREVIEW, fetch: barkpark() });
        assert.deepEqual([page.kind, page.noindex, page.headers['x-robots-tag']], ['page', true, 'noindex'],
          `${name} ${path}`);
      }
      const map = await answer('/sitemap.xml', { env: PREVIEW, fetch: barkpark() });
      assert.deepEqual([map.status, readSitemap(map.body)], [200, []], `${name} preview sitemap`);
    }
    const doc = await m.next.nextResponse('/', { env: PREVIEW, fetch: barkpark() });
    assert.ok((await doc.text()).includes('<meta name="robots" content="noindex">'), 'the preview robots meta');
  } },
  { area: 'starters', name: 'a Barkpark that fails, a missing or draft site is refused, never the sample',
    async run(m) {
      const down = Object.assign(async () => { throw new Error('offline'); }, { asked: [] });
      const cases = [[LIVE, down, 502], [{ ...ENV, AGILITY_SITE_ID: 'gone' }, barkpark(), 404],
        [{ ...ENV, AGILITY_SITE_ID: 'drafts.main' }, barkpark(), 500],
        [{ ...LIVE, AGILITY_PERSPECTIVE: 'Published' }, barkpark(), 500]];
      for (const [name, answer] of sides(m)) {
        for (const [env, fetch, status] of /** @type {[object, any, number][]} */ (cases)) {
          for (const path of ['/', '/sitemap.xml', '/about-us']) {
            const got = await answer(path, { env, fetch });
            assert.deepEqual([got.kind, got.status], ['refused', status], `${name} ${status} ${path}`);
            assert.ok(!got.body.includes('Example site') && !got.body.includes('site.example'), 'not the sample');
          }
        }
      }
      await assert.rejects(m.next.staticParams(LIVE, { fetch: down }), /502/);
      await assert.rejects(m.astro.staticPaths(LIVE, { fetch: down }), /502/);
    } },
  { area: 'starters', name: 'a fetched page whose section reuses a global id is refused', async run(m) {
    for (const [name, answer] of sides(m)) {
      const got = await answer('/', { env: LIVE, fetch: barkpark(documents('live-header')) });
      assert.deepEqual([got.kind, got.status, got.findings.map((/** @type {any} */ f) => f.code)],
        ['refused', 422, ['section-id']], name);
    }
  } },
];
