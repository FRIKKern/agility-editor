// A site path as a starter serves it (src/canvas/site-render.js): routeSite says what a path is and the page renderer
// draws a page between the site's header and footer, from its own sections or from Barkpark's PAGE_QUERY answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadSitePath, previewsDrafts, sitePaths } from '../src/canvas/site-render.js';
import { renderPageShape } from '../src/canvas/page-render.js';
import { nextPath, siteDocument } from '../starters/next/lib/agility.mjs';
import { requestPath } from '../src/model/site-paths.js';
import { readingOrder } from '../src/model/place.js';

/** @returns {any} a section of blocks, one row each across a 4-column frame */
const section = (id, blocks = [{ type: 'paragraph', id: `${id}-text`, text: `${id} words` }]) => ({
  type: 'section', id, blocks,
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: { wide: { cols: 4, ref: true,
      places: Object.fromEntries(blocks.map((b, i) => [b.id, { area: [i + 1, 1, i + 2, 5] }])) } } },
});

/** @returns {any} */
const site = () => ({
  type: 'site', id: 'site', baseUrl: 'https://example.test',
  globalSections: { header: section('top'), footer: section('bottom') },
  pages: [
    { id: 'home', path: '/', title: 'Home', sections: [section('home')] },
    { id: 'about', path: '/about', title: 'About', globals: ['footer'], sections: [section('about')] },
    { id: 'bare', path: '/bare', title: 'Bare', globals: [], sections: [section('bare')] },
    { id: 'quiet', path: '/quiet', title: 'Quiet', noindex: true, sections: [section('quiet')] },
    { id: 'soon', path: '/soon', title: 'Soon', draft: true, sections: [section('soon')] },
    { id: 'remote', path: '/remote', title: 'Remote' },
    { id: 'proto', path: '/__proto__', title: 'Proto', sections: [] },
  ],
  redirects: [
    { from: '/home', to: '/', status: 301 },
    { from: '/blog', to: 'https://blog.example.test/', status: 302 },
    { from: '/same', to: 'https://example.test/about', status: 307 },
    { from: '/team', to: '/about?tab=team#people', status: 308 },
    { from: '/norsk', to: '/blåbær', status: 301 },
  ],
});

/** The landmarks of a drawn page and the sections in each, in document order. */
const landmarks = (html) => [...html.matchAll(/<(header|main|footer) [^>]*>([\s\S]*?)<\/\1>/g)]
  .map(([, tag, inner]) => `${tag}:${[...inner.matchAll(/<section data-section="([^"]+)"/g)].map(([, id]) => id)}`);

/** A PAGE_QUERY answer for one stored page, as Barkpark gives it. */
const shape = (id, sections, extra = {}) => ({ id, draft: false, rev: `rev-${id}`, updatedAt: '2026-12-01T10:00:00Z',
  sections, fields: [], readingOrder: sections.flatMap((s) => readingOrder(s)), ...extra });
const CONFIG = { apiUrl: 'https://barkpark.example', dataset: 'site', apiVersion: '2025-02-19',
  perspective: 'published' };
/** A Barkpark stand-in that answers `{ result }` from `pages` by the query's $id. */
const barkpark = (pages) => async (href) => {
  const id = JSON.parse(new URL(href).searchParams.get('$id'));
  return { ok: true, status: 200, json: async () => ({ result: Object.hasOwn(pages, id) ? pages[id] : null }) };
};

test('a site path draws its page between the header and footer it shows, as one HTML document', async () => {
  const home = await loadSitePath(site(), '/?ref=mail#top');
  assert.deepEqual([home.kind, home.status, home.title, home.noindex], ['page', 200, 'Home', false]);
  assert.deepEqual(landmarks(home.body), ['header:top', 'main:home', 'footer:bottom']);
  assert.match(home.body, /^<header data-agility-page="home" data-agility-part="header">/);
  assert.deepEqual(home.headers, { 'content-type': 'text/html; charset=utf-8',
    'content-security-policy': "script-src 'none'" });
  assert.match(home.body, /<\/header>\n<main data-agility-page="home">[\s\S]*<\/main>\n<footer [^>]*>[\s\S]*<\/footer>$/);
  assert.equal(home.css, renderPageShape({ id: 'home', draft: false, rev: 'site', updatedAt: null,
    sections: [site().globalSections.header, section('home'), site().globalSections.footer], fields: [],
    readingOrder: ['top-text', 'home-text', 'bottom-text'] }).css);
  // Every part's grid rule is scoped by its place on the whole page, so the header's never reaches the main.
  for (const at of [0, 1, 2]) assert.match(home.css, new RegExp(`\\[data-agility-at="${at}"\\] > :nth-child\\(1\\)`));
  assert.deepEqual(landmarks((await loadSitePath(site(), '/about')).body), ['main:about', 'footer:bottom']);
  assert.deepEqual(landmarks((await loadSitePath(site(), '/bare')).body), ['main:bare']);
  assert.deepEqual(landmarks((await loadSitePath(site(), '/x/../about')).body), ['main:about', 'footer:bottom']);
  const proto = await loadSitePath(site(), '/__proto__');
  assert.deepEqual(landmarks(proto.body), ['header:top', 'main:', 'footer:bottom']);
  assert.match(proto.body, /<main data-agility-page="proto">\n<section data-live-empty>/);
});

test('without slots the renderer draws one main, as before; a header or footer slot is its own landmark', () => {
  const page = shape('p', [section('a'), section('b'), section('c')]);
  const plain = renderPageShape(page);
  assert.equal(plain.status, 200);
  assert.deepEqual(landmarks(plain.html), ['main:a,b,c']);
  assert.deepEqual(renderPageShape(page, { slots: /** @type {any} */ ('header') }), plain);
  const slotted = renderPageShape(page, { slots: ['header', 'aside', 'footer'] });
  assert.deepEqual(landmarks(slotted.html), ['header:a', 'main:b', 'footer:c']);
  assert.equal(slotted.css, plain.css);
});

test('redirects answer their status and a header-safe Location, and no body', async () => {
  const at = async (path, options) => {
    const answer = await loadSitePath(site(), path, options);
    return [answer.kind, answer.status, answer.headers.location, answer.body];
  };
  assert.deepEqual(await at('/home?utm=1'), ['redirect', 301, '/', '']);
  assert.deepEqual(await at('/blog'), ['redirect', 302, 'https://blog.example.test/', '']);
  assert.deepEqual(await at('/same'), ['redirect', 307, 'https://example.test/about', '']);
  assert.deepEqual(await at('/team'), ['redirect', 308, '/about?tab=team#people', '']);
  assert.deepEqual(await at('/norsk'), ['redirect', 301, '/bl%C3%A5b%C3%A6r', '']);
  assert.deepEqual(await at('/site/home', { mount: '/site' }), ['redirect', 301, '/site/', '']);
});

test('/sitemap.xml lists the published pages a search engine may index, and no draft or noindex page', async () => {
  const map = await loadSitePath(site(), '/sitemap.xml');
  assert.deepEqual([map.kind, map.status, map.headers], ['sitemap', 200,
    { 'content-type': 'application/xml; charset=utf-8' }]);
  assert.deepEqual([...map.body.matchAll(/<loc>([^<]*)<\/loc>/g)].map(([, loc]) => loc), ['https://example.test/',
    'https://example.test/__proto__', 'https://example.test/about', 'https://example.test/bare',
    'https://example.test/remote']);
  const preview = await loadSitePath(site(), '/sitemap.xml', { drafts: true });
  assert.equal(preview.body, map.body, 'a preview never puts a draft in the sitemap');
});

test('a draft page is missing unless the host previews drafts, and is then marked noindex', async () => {
  assert.deepEqual(await loadSitePath(site(), '/soon'), { kind: 'missing', status: 404,
    headers: { 'content-type': 'text/plain; charset=utf-8' }, body: 'Not found.', findings: [] });
  const soon = await loadSitePath(site(), '/soon', { drafts: true });
  assert.deepEqual([soon.status, soon.noindex, soon.headers['x-robots-tag']], [200, true, 'noindex']);
  assert.match(soon.body, /<main data-agility-page="soon" data-draft>/);
  const quiet = await loadSitePath(site(), '/quiet');
  assert.deepEqual([quiet.status, quiet.noindex, quiet.headers['x-robots-tag']], [200, true, 'noindex']);
  assert.doesNotMatch(quiet.body, /data-draft/);
});

test('paths that are not on the site, or not site paths, are 404 and never another host', async () => {
  for (const path of ['/nope', '/about/', '/ABOUT', 'about', '//example.test/about', '/a/..//other.test/page',
    '/constructor', '/toString', '/hasOwnProperty', '/__defineGetter__', '', 42, null, undefined, { toString: () => '/' }]) {
    const answer = await loadSitePath(site(), /** @type {any} */ (path));
    assert.deepEqual([answer.kind, answer.status], ['missing', 404], String(path));
  }
});

test('an invalid site is refused with 422 and its findings, never a throw, and is left as it was', async () => {
  const value = site();
  value.redirects.push({ from: '/loop', to: '/loop', status: 301 });
  const before = structuredClone(value);
  const answer = await loadSitePath(value, '/');
  assert.deepEqual([answer.kind, answer.status, answer.findings.map(({ code }) => code)],
    ['refused', 422, ['redirect-loop']]);
  assert.equal(answer.body, 'Agility site not drawn (422): redirects.5.to: a redirect leads back to its own source.');
  assert.deepEqual(value, before);
  for (const to of ['//other.test/page', '/a/..//other.test/page', 'javascript:alert(1)', 'https://example.test/a\nb']) {
    const away = site();
    away.redirects.push({ from: '/away', to, status: 301 });
    const refused = await loadSitePath(away, '/away');
    assert.deepEqual([refused.kind, refused.status, refused.headers.location], ['refused', 422, undefined], to);
  }
  for (const bad of [null, [], 'site', { ...site(), type: 'page' }, { ...site(), pages: [] }]) {
    assert.equal((await loadSitePath(bad, '/')).status, 422);
    assert.deepEqual(sitePaths(bad), []);
  }
});

test('a site with getters or a trapping proxy is refused without running them', async () => {
  let reads = 0;
  const typed = Object.defineProperty(site(), 'type', { enumerable: true, get() { reads++; return 'site'; } });
  const header = site();
  Object.defineProperty(header.globalSections.header, 'id', { enumerable: true, get() { reads++; return 'top'; } });
  const trap = new Proxy(site(), { ownKeys() { reads++; throw new Error('trap'); } });
  for (const value of [typed, header]) {
    const answer = await loadSitePath(value, '/');
    assert.deepEqual([answer.kind, answer.status, answer.findings[0].code], ['refused', 422, 'site-data']);
  }
  assert.equal(reads, 0);
  assert.deepEqual([(await loadSitePath(trap, '/')).status, sitePaths(trap)], [422, []]);
});

test('words and titles are text: nothing a site stores runs or closes its element, in the document Next writes', async () => {
  const value = site();
  value.pages[0].title = '</title><script>alert(1)</script>';
  value.pages[0].sections = [section('home', [{ type: 'heading', id: 'h', level: 1,
    heading: '<img src=x onerror=alert(1)></style>' }])];
  value.globalSections.footer = section('bottom', [{ type: 'link', id: 'l', text: 'Go', href: 'javascript:alert(1)' }]);
  const home = await loadSitePath(value, '/');
  assert.equal(home.status, 200);
  const document = siteDocument(home);
  assert.match(document, /<title>&lt;\/title&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/title>/);
  assert.match(home.body, /&lt;img src=x onerror=alert\(1\)&gt;&lt;\/style&gt;/);
  assert.doesNotMatch(document, /<script|<img|javascript:/);
  assert.equal(document.match(/<\/style>/g).length, 1);
  assert.match(document, /^<!doctype html>\n[\s\S]*<style>[\s\S]*<\/style>\n<\/head>\n<body>\n<header/);
  assert.doesNotMatch(document, /robots/);
  assert.match(siteDocument({ ...home, noindex: true }), /<meta name="robots" content="noindex">\n<title>/);
});

test('a page without sections is read from Barkpark by its id with PAGE_QUERY', async () => {
  const asked = [];
  const pages = { remote: shape('remote', [section('remote-body')]) };
  const fetch = async (href, init) => (asked.push(href), barkpark(pages)(href, init));
  const remote = await loadSitePath(site(), '/remote', { config: CONFIG, fetch });
  assert.deepEqual([remote.status, remote.noindex], [200, false]);
  assert.deepEqual(landmarks(remote.body), ['header:top', 'main:remote-body', 'footer:bottom']);
  assert.equal(asked.length, 1);
  assert.equal(JSON.parse(new URL(asked[0]).searchParams.get('$id')), 'remote');
  // A page that lists its own sections, a redirect and the sitemap never ask Barkpark.
  for (const path of ['/', '/home', '/sitemap.xml']) await loadSitePath(site(), path, { config: CONFIG, fetch });
  assert.equal(asked.length, 1);
  // Without settings the page shows only the site's header and footer.
  assert.deepEqual(landmarks((await loadSitePath(site(), '/remote')).body), ['header:top', 'main:', 'footer:bottom']);
});

test('Barkpark\'s answer decides: none is a 404, a broken or clashing page a 422, a failure its 502', async () => {
  const at = (pages, options = {}) => loadSitePath(site(), '/remote', { config: CONFIG, fetch: barkpark(pages),
    ...options });
  const none = await at({});
  assert.deepEqual([none.kind, none.status], ['missing', 404]);
  const broken = await at({ remote: { ...shape('remote', [section('x')]), readingOrder: [] } });
  assert.deepEqual([broken.kind, broken.status, broken.findings.map(({ path }) => path)],
    ['refused', 422, ['readingOrder']]);
  const clash = await at({ remote: shape('remote', [section('top')]) });
  assert.deepEqual([clash.status, clash.body], [422,
    'Agility page not drawn (422): sections.0.id: the site\'s header has this section id.']);
  const down = await loadSitePath(site(), '/remote', { config: CONFIG, fetch: async () => { throw new Error('x'); } });
  assert.deepEqual([down.kind, down.status, down.body], ['refused', 502,
    'Agility page not drawn (502): the top: Barkpark could not be reached.']);
  const unset = await loadSitePath(site(), '/remote', { config: { ...CONFIG, apiUrl: '' }, fetch: barkpark({}) });
  assert.deepEqual([unset.status, unset.findings.map(({ path }) => path)], [500, ['apiUrl']]);
  const draft = await at({ remote: shape('remote', [section('r')], { draft: true }) },
    { config: { ...CONFIG, perspective: 'drafts' } });
  assert.deepEqual([draft.status, draft.noindex, draft.headers['x-robots-tag']], [200, true, 'noindex']);
  assert.match(draft.body, /data-draft/);
  // A drafts perspective previews the site's draft pages too.
  const soon = await loadSitePath(site(), '/soon', { config: { ...CONFIG, perspective: 'drafts' } });
  assert.deepEqual([soon.status, soon.noindex], [200, true]);
});

test('only a perspective Barkpark has, other than published, previews drafts: a typo fails closed', async () => {
  for (const perspective of ['Published', 'PUBLISHED', 'draft', ' drafts', '', 'published', undefined, null, 1]) {
    const config = /** @type {any} */ ({ ...CONFIG, perspective });
    assert.equal(previewsDrafts(config), false, String(perspective));
    assert.equal((await loadSitePath(site(), '/soon', { config })).status, 404, String(perspective));
  }
  assert.equal(previewsDrafts(undefined), false);
  for (const perspective of ['drafts', 'previewDrafts', 'raw']) assert.equal(previewsDrafts({ perspective }), true);
});

test('Next\'s catch-all segments name the path they were asked as', () => {
  const cases = [[undefined, '/'], [[], '/'], [['about'], '/about'], [['a', 'b'], '/a/b'], [['blåbær'], '/blåbær'],
    [['a?b'], '/a%3Fb'], [['a#b'], '/a%23b'], [['//other.test'], '/%2F%2Fother.test'], [['a b'], '/a%20b'],
    [['a\\b'], '/a%5Cb'], [['100%'], '/100%25'], ['about', '/']];
  for (const [segments, path] of cases) assert.equal(nextPath(segments), path, String(segments));
  assert.equal(requestPath(nextPath(['blåbær'])), requestPath('/bl%C3%A5b%C3%A6r'));
  assert.equal(requestPath(nextPath(['//other.test'])), '/%2F%2Fother.test');
});

test('sitePaths lists the pages a static build draws, then the redirect sources', () => {
  assert.deepEqual(sitePaths(site()), ['/', '/about', '/bare', '/quiet', '/remote', '/__proto__', '/home', '/blog',
    '/same', '/team', '/norsk']);
  assert.deepEqual(sitePaths(site(), { drafts: true }).slice(0, 6), ['/', '/about', '/bare', '/quiet', '/soon',
    '/remote']);
});
