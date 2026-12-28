// A page whose stored path holds an encoded character opens in the Astro starter (starters/astro/src/lib/agility.mjs).
// The route hands the rest param decoded, so `/a%20b` is asked for as `a b`. The params here are the ones staticPaths
// writes, and a request is taken to hand the same: Astro itself does not run here. Synthetic data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadSitePath } from '../src/canvas/site-render.js';
import { siteConfig } from '../src/core/page-fetch.js';
import { createM1Page } from '../src/model/m1-page.js';
import { runQuery } from '../scripts/lib/dev-query.mjs';
import { astroAnswer, astroPath, staticPaths } from '../starters/astro/src/lib/agility.mjs';

const ENV = { AGILITY_API_URL: 'https://barkpark.example', AGILITY_DATASET: 'site' };
const DRAFTS = { ...ENV, AGILITY_PERSPECTIVE: 'drafts' };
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

test('every page the sitemap lists opens by the param Astro is given for it, encoded characters too', async () => {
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

test('a draft at an encoded path opens in a drafts preview, marked noindex', async () => {
  const site = siteOf([page('plan', '/a%20b', { draft: true })]);
  assert.deepEqual(await params(site, DRAFTS), [undefined, 'a b']);
  const preview = await open(site, 'a b', { env: DRAFTS });
  isPage(preview, 'plan');
  assert.deepEqual([preview.noindex, preview.headers['x-robots-tag']], [true, 'noindex']);
});

test('of the pages Astro hands alike the first opens, and a hidden draft among them hides none', async () => {
  const site = siteOf([page('draft', '/a(b)', { draft: true }), page('first', '/a%28b%29'),
    page('second', '/a(b%29')]);
  assert.deepEqual(await params(site), [undefined, 'a(b)', 'a(b)']);
  isPage(await open(site, 'a(b)'), 'first');
});

test('control: a path that opened by itself opens the same page', async () => {
  const stored = [['/about', 'about'], ['/C%2B%2B', 'C%2B%2B'], ['/what%3F', 'what%3F'], ['/caf%C3%A9', 'café'],
    ['/a/b', 'a/b'], ['/a%20b', 'a%20b']];
  const site = siteOf(stored.map(([path], i) => page(`p${i}`, path)));
  isPage(await open(site, undefined), 'home');
  for (const [i, [path, param]] of stored.entries()) isPage(await open(site, param), `p${i}`, path);
});

test('control: when the site stores the path itself, its answer stands', async () => {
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
    assert.deepEqual(await open(site, param), { kind: 'missing', status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8' }, body: 'Not found.', findings: [] }, param);
});
