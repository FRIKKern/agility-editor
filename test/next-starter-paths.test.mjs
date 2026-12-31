// Next hands its catch-all route a path's decoded segments, without the slash a path ends in: `/C%2B%2B` and `/C++`
// come as the same `C++`. A page at either opens in the Next starter (starters/next/lib/agility.mjs) when nothing is at
// the path those segments spell, and what answers at that path answers as before. Synthetic data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextAnswer, nextPath, nextResponse, staticParams } from '../starters/next/lib/agility.mjs';

const BASE = 'https://docs.example';
const ENV = { AGILITY_API_URL: 'https://barkpark.example', AGILITY_DATASET: 'site' };

/** A site with a page at each path, titled by the path as stored.
 * @param {string[]} paths @param {object[]} redirects */
const siteOf = (paths, redirects = []) => ({ type: 'site', id: 'docs', baseUrl: BASE, redirects,
  pages: paths.map((path, i) => ({ id: `p${i}`, path, title: path, sections: [] })) });
/** The segments Next hands for a request path, as its route matcher decodes them. @param {string} path */
const handed = (path) => new URL(path, BASE).pathname.split('/').filter(Boolean).map(decodeURIComponent);
/** The starter's answer for a path a reader asks for. */
const ask = (site, path, options = {}) => nextAnswer(nextPath(handed(path)), { env: {}, site, ...options });
/** What a reader gets: the page's title, or the redirect's Location, with the status. */
const got = ({ status, title, headers }) => [status, title ?? headers.location];

/** Stored encoded, though a URL also carries each character as it is. */
const ENCODED = ['/C%2B%2B', '/docs/C%2B%2B/intro', '/a%26b', '/a%3Db', '/a%40b', '/a%3Ab', '/a%2Cb', '/a%3Bb',
  '/a%24b', '/a%21b', '/a%27b', '/a%28b%29', '/a%2Ab', '/a%7Eb', '/a%7Cb', '/%41bout'];

test('Next: every page the sitemap lists opens, also where its path holds an encoded character', async () => {
  const site = siteOf(ENCODED);
  const { body } = await ask(site, '/sitemap.xml');
  const listed = [...body.matchAll(/<loc>([^<]*)<\/loc>/g)].map(([, loc]) => loc.slice(BASE.length));
  assert.deepEqual(listed.sort(), [...ENCODED].sort());
  for (const path of listed) assert.deepEqual(got(await ask(site, path)), [200, path]);
});

test('Next: every page staticParams lists opens, and a redirect at a plain path leads on', async () => {
  const site = siteOf(ENCODED, [{ from: '/old', to: '/a%26b', status: 301 }]);
  const answers = [];
  for (const { path } of await staticParams({}, { site }))
    answers.push(await nextAnswer(nextPath(path), { env: {}, site }));
  assert.deepEqual(answers.map(got), [...ENCODED.map((path) => [200, path]), [301, '/a%26b']]);
});

test('Next: a page stored with a slash at its end, or two in a row, opens', async () => {
  const site = siteOf(['/guide/', '/a//b']);
  assert.deepEqual(got(await ask(site, '/guide/')), [200, '/guide/']);
  assert.deepEqual(got(await ask(site, '/a//b')), [200, '/a//b']);
});

test('Next: a path that opened by its own reading opens as before, and a path not on the site is a 404', async () => {
  const paths = ['/about', '/C++', "/a&b=c@d:e,f;g$h!i'(j)*k~l", '/a%20b', '/100%25', '/a%2Fb', '/a%3Fb', '/a%23b',
    '/a%5Cb', '/a%252Bb', '/bl%C3%A5b%C3%A6r', '/日本'];
  const site = siteOf(paths, [{ from: '/old&new', to: '/about', status: 308 }]);
  for (const path of paths) assert.deepEqual(got(await ask(site, path)), [200, path]);
  assert.deepEqual(got(await ask(site, '/C%2B%2B')), [200, '/C++']);
  assert.deepEqual(got(await ask(site, '/blåbær')), [200, '/bl%C3%A5b%C3%A6r']);
  assert.deepEqual(got(await ask(site, '/old&new')), [308, '/about']);
  const map = await ask(site, '/sitemap.xml');
  assert.deepEqual([map.kind, map.status, map.body.match(/<loc>/g)?.length], ['sitemap', 200, paths.length]);
  // `/a/b` is two segments and `/a%2Fb` one; `/a%2Bb` is `a+b`, not the `a%2Bb` the site has.
  for (const path of ['/a/b', '/a%2Bb', '/c++', '/nowhere', '/%2F%2Fother.test', '/__proto__'])
    assert.equal((await ask(site, path)).status, 404, path);
});

test('Next: of /C++ and /C%2B%2B, the one written plainly opens for both, and each by its own path', async () => {
  for (const paths of [['/C++', '/C%2B%2B'], ['/C%2B%2B', '/C++']]) {
    const site = siteOf(paths);
    for (const path of paths) {
      assert.deepEqual(got(await ask(site, path)), [200, '/C++'], path);
      assert.deepEqual(got(await nextAnswer(path, { env: {}, site })), [200, path]);
    }
  }
  // The sitemap keeps its own address the same way.
  assert.equal((await ask(siteOf(['/sitemap%2Exml']), '/sitemap%2Exml')).kind, 'sitemap');
});

test('Next: a draft at an encoded path opens only in a preview, and hides no published page', async () => {
  const site = siteOf(['/C%2B%2B', '/a+b', '/a%2Bb']);
  site.pages[0].draft = true;
  site.pages[1].draft = true;
  assert.equal((await ask(site, '/C%2B%2B')).status, 404);
  assert.deepEqual(got(await ask(site, '/a%2Bb')), [200, '/a%2Bb']);
  const preview = await ask(site, '/C%2B%2B', { env: { ...ENV, AGILITY_PERSPECTIVE: 'drafts' } });
  assert.deepEqual([...got(preview), preview.noindex], [200, '/C%2B%2B', true]);
});

test('Next: a redirect at the path Next spells stands, also one to a page Next hands alike', async () => {
  for (const [from, to, page] of [['/C++', '/C%2B%2B', '/C%2B%2B'],
    ['/C++', `${BASE}/C%2B%2B?from=old#top`, '/C%2B%2B'], ['/guide', '/guide/', '/guide/']]) {
    const site = siteOf(['/', page], [{ from, to, status: 301 }]);
    assert.deepEqual(got(await ask(site, from)), [301, to]);
    assert.deepEqual(got(await ask(site, page)), [301, to]);
  }
});

test('Next: a preview on another address sends readers to the site\'s own, as its redirect says', async () => {
  const live = { from: '/C++', to: `${BASE}/C%2B%2B?src=old#top`, status: 302 };
  const site = siteOf(['/'], [live, { from: '/C++/', to: '/cpp', status: 302 },
    { from: '/cpp/', to: '/C%2B%2B', status: 302 }]);
  for (const path of ['/C++', '/C%2B%2B', '/C++/']) assert.deepEqual(got(await ask(site, path)), [302, live.to], path);
  assert.equal((await ask(site, '/cpp')).status, 404);
  assert.deepEqual(got(await ask(siteOf(['/', '/C++/'], [live]), '/C++')), [302, live.to]);
});

test('Next: a redirect never answers for a path that is a 404, so none tells where a draft is', async () => {
  const site = siteOf(['/', '/secret'], [{ from: '/old/', to: '/secret', status: 301 },
    { from: '/c%2B%2B', to: '/', status: 301 }]);
  site.pages[1].draft = true;
  for (const path of ['/old/', '/old', '/c%2B%2B', '/c++'])
    assert.deepEqual(got(await ask(site, path)), [404, undefined], path);
});

test('Next: a redirect elsewhere leads where it did, and one Next would send back to itself is a 404', async () => {
  for (const to of ['/cpp', 'https://other.example/C%2B%2B']) {
    const site = siteOf(['/cpp', '/C%2B%2B'], [{ from: '/C++', to, status: 302 }]);
    assert.deepEqual(got(await ask(site, '/C++')), [302, to]);
  }
  // The site has these only encoded or with a closing slash, and nothing at the path Next spells.
  for (const [from, to] of [['/C%2B%2B', '/C++'], ['/guide/', '/guide']])
    assert.equal((await ask(siteOf(['/'], [{ from, to, status: 301 }]), from)).status, 404, from);
});

test('Next: a page Barkpark lacks leaves room for the other, and one Barkpark can\'t give is refused', async () => {
  const site = siteOf(['/C++', '/C%2B%2B']);
  delete site.pages[0].sections;
  const asked = [];
  const fetch = async (href) => {
    asked.push(JSON.parse(new URL(href).searchParams.get('$id')));
    return { ok: true, status: 200, json: async () => ({ result: null }) };
  };
  assert.deepEqual(got(await ask(site, '/C%2B%2B', { env: ENV, fetch })), [200, '/C%2B%2B']);
  assert.deepEqual(asked, ['p0']);
  const remote = siteOf(['/C%2B%2B']);
  delete remote.pages[0].sections;
  await assert.rejects(nextResponse('/C++', { env: ENV, site: remote, fetch: async () => { throw new Error('x'); } }),
    { message: 'Agility page not drawn (502): the top: Barkpark could not be reached.' });
});

test('Next: the route file opens the page of a Barkpark site at an encoded path', async () => {
  const env = { ...ENV, AGILITY_SITE_ID: 'docs' }, saved = globalThis.fetch;
  Object.assign(process.env, env);
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ result: siteOf(['/C%2B%2B']) }) });
  try {
    const route = await import(new URL('../starters/next/app/[[...path]]/route.js', import.meta.url).href);
    assert.deepEqual(await route.generateStaticParams(), [{ path: ['C++'] }]);
    const response = await route.GET(new Request(`${BASE}/C%2B%2B`), { params: Promise.resolve({ path: ['C++'] }) });
    assert.equal(response.status, 200);
    assert.match(await response.text(), /<title>\/C%2B%2B<\/title>[\s\S]*<main data-agility-page="p0">/);
  } finally {
    globalThis.fetch = saved;
    for (const name of Object.keys(env)) delete process.env[name];
  }
});
