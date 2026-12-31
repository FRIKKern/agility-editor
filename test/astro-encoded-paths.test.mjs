// Synthetic pages in the Astro starter (starters/astro/src/lib/agility.mjs). We check the entries staticPaths
// writes and supply route params separately. Astro itself does not run here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadSitePath } from '../src/canvas/site-render.js';
import { siteConfig } from '../src/core/page-fetch.js';
import { createM1Page } from '../src/model/m1-page.js';
import { runQuery } from '../scripts/lib/dev-query.mjs';
import { astroAnswer, astroPath, staticPaths } from '../starters/astro/src/lib/agility.mjs';

const ENV = { AGILITY_API_URL: 'https://barkpark.example', AGILITY_DATASET: 'site' };
const DRAFTS = { ...ENV, AGILITY_PERSPECTIVE: 'drafts' };
const NOT_FOUND = { kind: 'missing', status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' },
  body: 'Not found.', findings: [] };
const noFetch = async () => { throw new Error('Barkpark is not asked for a page with its own sections'); };

/** A page at `path` with its own section, so Barkpark is not asked. */
const page = (id, path, extra = {}) => ({ id, path, title: `Title ${id}`, sections: [createM1Page()], ...extra });
const siteOf = (pages, redirects = []) => ({ type: 'site', id: 'encoded', baseUrl: 'https://site.example',
  pages: [page('home', '/'), ...pages], redirects });
/** What the route answers for the rest param `param`. */
const open = (site, param, { env = ENV, fetch = noFetch } = {}) => astroAnswer(astroPath(param), { env, fetch, site });
const params = async (site, env = ENV) => (await staticPaths(env, { site })).map((entry) => entry.params.path);
/** Asserts that `answer` is the page `id`, drawn. */
function isPage(answer, id, where) {
  assert.deepEqual([answer.kind, answer.status, answer.title], ['page', 200, `Title ${id}`], where);
  assert.ok(answer.body.includes(`<main data-agility-page="${id}"`), where);
}
/** A stand-in Barkpark that answers PAGE_QUERY over `docs`; `asked` keeps the page ids. */
function barkpark(docs) {
  const asked = [];
  const fetch = async (href) => {
    const { searchParams } = new URL(href), id = JSON.parse(searchParams.get('$id'));
    asked.push(id);
    const result = await runQuery(docs, searchParams.get('query'), { id }, searchParams.get('perspective'));
    return { ok: true, status: 200, json: async () => ({ result, ms: 1 }) };
  };
  return { asked, fetch };
}

test('the starter opens each of seven sitemap pages by its decoded parameter', async () => {
  const stored = [['/a%20b', 'a b'], ['/100%25', '100%'], ['/a%28b%29', 'a(b)'], ['/caf%c3%a9', 'café'],
    ['/%41bc', 'Abc'], ['/a%5Cb', 'a\\b'], ['/docs/a%20b', 'docs/a b']];
  const site = siteOf(stored.map(([path], i) => page(`p${i}`, path)));
  assert.deepEqual(await params(site), [undefined, ...stored.map(([, param]) => param)]);
  const map = await astroAnswer('/sitemap.xml', { env: ENV, fetch: noFetch, site });
  for (const [i, [path, param]] of stored.entries()) {
    assert.ok(map.body.includes(`<loc>https://site.example${path}</loc>`), path);
    const answer = await open(site, param);
    isPage(answer, `p${i}`, path);
    assert.deepEqual(answer, await loadSitePath(site, path, { config: siteConfig(ENV) }), path);
  }
});

test('a page at an encoded path with no sections is read from Barkpark by its id, once', async () => {
  const { asked, fetch } = barkpark([{ _id: 'spaced', _type: 'page', _rev: 'r1',
    _updatedAt: '2026-12-01T10:00:00.000Z', sections: [createM1Page()], fields: [] }]);
  const site = siteOf([{ id: 'spaced', path: '/a%20b', title: 'Title spaced' }]);
  isPage(await open(site, 'a b', { fetch }), 'spaced');
  assert.deepEqual(asked, ['spaced']);
});

test('a page at an encoded path that is broken, or that Barkpark fails to give, is refused as any other', async () => {
  const site = siteOf([{ id: 'spaced', path: '/a%20b', title: 'Title spaced' },
    { id: 'plain', path: '/plain', title: 'Title plain' }]);
  const broken = createM1Page();
  broken.layout.frames.wide.ref = false;
  const docs = ['spaced', 'plain'].map((id) => ({ _id: id, _type: 'page', _rev: 'r1',
    _updatedAt: '2026-12-01T10:00:00.000Z', sections: [broken], fields: [] }));
  const offline = async () => { throw new Error('offline'); };
  for (const [fetch, status, body] of [
    [barkpark(docs).fetch, 422,
      'Agility page not drawn (422): sections.0.layout.frames: exactly one frame has ref: true, found 0.'],
    [offline, 502, 'Agility page not drawn (502): the top: Barkpark could not be reached.']]) {
    const plain = await open(site, 'plain', { fetch });
    assert.deepEqual([plain.kind, plain.status, plain.body], ['refused', status, body]);
    assert.deepEqual(await open(site, 'a b', { fetch }), plain);
  }
});

test('control: a page at an encoded path that Barkpark does not have is a 404', async () => {
  const site = siteOf([{ id: 'spaced', path: '/a%20b', title: 'Title spaced' }]);
  const gone = await open(site, 'a b', { fetch: barkpark([]).fetch });
  assert.deepEqual([gone.kind, gone.status, gone.body], ['missing', 404, 'Not found.']);
});

test('a draft at an encoded path opens in a drafts preview, marked noindex', async () => {
  const site = siteOf([page('plan', '/a%20b', { draft: true })]);
  assert.deepEqual(await params(site, DRAFTS), [undefined, 'a b']);
  const preview = await open(site, 'a b', { env: DRAFTS });
  isPage(preview, 'plan');
  assert.deepEqual([preview.noindex, preview.headers['x-robots-tag']], [true, 'noindex']);
});

test('a missing path stays missing when two encoded pages match', async () => {
  const site = siteOf([page('first', '/a%28b)'), page('second', '/a(b%29')]);
  assert.deepEqual(await params(site), [undefined, 'a(b)', 'a(b)']);
  assert.deepEqual(await open(site, 'a(b)'), NOT_FOUND);
});

test('a missing path stays missing when a page and a redirect match', async () => {
  const site = siteOf([page('spaced', '/%61%20b'), page('about', '/about')],
    [{ from: '/a%20b', to: '/about', status: 301 }]);
  assert.deepEqual(await params(site), [undefined, 'a b', 'about', 'a b']);
  assert.deepEqual(await open(site, 'a b'), NOT_FOUND);
});

test('a hidden draft blocks fallback to an encoded page with the same parameter', async () => {
  for (const path of ['/a(b)', '/a%28b)']) {
    const site = siteOf([page('draft', path, { draft: true }), page('shown', '/a%28b%29')]);
    assert.deepEqual(await params(site), [undefined, 'a(b)'], path);
    assert.deepEqual(await open(site, 'a(b)'), NOT_FOUND, path);
  }
});

test('the two static entries for /a%2520b and /a%20b lead to the same missing route', async () => {
  const site = siteOf([page('twice', '/a%2520b'), page('once', '/a%20b')]);
  assert.deepEqual(await params(site), [undefined, 'a%20b', 'a b']);
  // Astro decodes again before calling the route. Both entries arrive as a b.
  assert.deepEqual(await open(site, 'a b'), NOT_FOUND);
});

test('decoding to a literal percent keeps the last valid result and counts every match', async () => {
  const deep = page('deep', '/100%252525'), single = page('single', '/100%25');
  isPage(await open(siteOf([single]), '100%'), 'single');
  assert.deepEqual(await open(siteOf([deep, single]), '100%'), NOT_FOUND);
  isPage(await open(siteOf([deep]), '100%'), 'deep');
});

test('control: a path that opened by itself opens the same page', async () => {
  const stored = [['/about', 'about'], ['/C%2B%2B', 'C%2B%2B'], ['/what%3F', 'what%3F'], ['/caf%C3%A9', 'café'],
    ['/a/b', 'a/b']];
  const site = siteOf(stored.map(([path], i) => page(`p${i}`, path)));
  isPage(await open(site, undefined), 'home');
  for (const [i, [path, param]] of stored.entries()) isPage(await open(site, param), `p${i}`, path);
});

test('control: the sitemap and stored paths keep their answers before any fallback', async () => {
  const maps = siteOf([page('dot', '/sitemap%2Exml'), page('letter', '/%73itemap.xml')]);
  const map = await open(maps, 'sitemap.xml');
  assert.deepEqual([map.kind, map.status], ['sitemap', 200]);
  const twin = page('twin', '/a%28b%29');
  isPage(await open(siteOf([twin, page('own', '/a(b)')]), 'a(b)'), 'own');
  const moved = await open(siteOf([twin, page('about', '/about')], [{ from: '/a(b)', to: '/about', status: 308 }]),
    'a(b)');
  assert.deepEqual([moved.kind, moved.status, moved.headers.location], ['redirect', 308, '/about']);
  // A page Barkpark does not have is a 404, and is asked for once.
  const { asked, fetch } = barkpark([]);
  const gone = await open(siteOf([twin, { id: 'gone', path: '/a(b)', title: 'Gone' }]), 'a(b)', { fetch });
  assert.deepEqual([gone.kind, gone.status, asked], ['missing', 404, ['gone']]);
});

test('control: a draft outside a preview, a redirect and a path the site does not have stay a 404', async () => {
  const site = siteOf([page('plan', '/a%20b', { draft: true }), page('about', '/about')],
    [{ from: '/c%20d', to: '/about', status: 301 }]);
  assert.deepEqual(await params(site), [undefined, 'about', 'c d']);
  for (const param of ['a b', 'c d', 'about/', 'nowhere', 'no where', '100%'])
    assert.deepEqual(await open(site, param), NOT_FOUND, param);
});
