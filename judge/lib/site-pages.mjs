// M4.1's checks on what a reader gets (./site-ships.mjs runs them): each page drawn between the header and footer it
// shows, every section id on it unique, and /sitemap.xml as valid XML that lists only published, indexable pages.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { BASE, body, edited, judgeSite, refuses } from './site-ships.mjs';

/** @typedef {import('./site-ships.mjs').Check} Check */

export const SITEMAP_NS = 'http://www.sitemaps.org/schemas/sitemap/0.9';
// Read as the repo's other jsdom users read it: required, so its own sources stay out of the typecheck.
const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { DOMParser } = new JSDOM('').window;

/** The landmarks a drawn page holds, in order, each with the section ids inside it. @param {string} html */
export function landmarks(html) {
  return [...html.matchAll(/<(header|main|footer)\b[^>]*>([\s\S]*?)<\/\1>/g)].map(([, tag, inner]) =>
    `${tag}:${[...inner.matchAll(/<section data-section="([^"]+)"/g)].map(([, id]) => id).join(',')}`);
}

/** Every id attribute a drawn page holds. @param {string} html */
const ids = (html) => [...html.matchAll(/\sid="([^"]*)"/g)].map(([, id]) => id);

/**
 * A sitemap read as XML: its `<loc>`s and `<lastmod>`s as text, or a throw when it is not well-formed sitemap XML.
 * @param {string} xml
 */
export function readSitemap(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  assert.equal(doc.getElementsByTagName('parsererror').length, 0, 'the sitemap is not well-formed XML');
  const root = doc.documentElement;
  assert.deepEqual([root.localName, root.namespaceURI], ['urlset', SITEMAP_NS]);
  const urls = [...root.children];
  assert.ok(urls.every((url) => url.localName === 'url' && url.namespaceURI === SITEMAP_NS), 'only url entries');
  const text = (/** @type {Element} */ url, /** @type {string} */ tag) =>
    url.getElementsByTagNameNS(SITEMAP_NS, tag)[0]?.textContent ?? null;
  return urls.map((url) => ({ loc: text(url, 'loc'), lastmod: text(url, 'lastmod') }));
}

/** The judge's sitemap: published, indexable pages in pathname order, `/a&b'c` escaped in the bytes. */
export const JUDGE_SITEMAP = [
  { loc: `${BASE}/`, lastmod: null },
  { loc: `${BASE}/Zeta`, lastmod: '2026-12-02' },
  { loc: `${BASE}/a&b'c`, lastmod: null },
  { loc: `${BASE}/about`, lastmod: '2026-12-01T09:30:00+01:00' },
  { loc: `${BASE}/bare`, lastmod: null },
];

/** @type {Check[]} */
export const GLOBAL_CHECKS = [
  { area: 'globals', name: 'each page is drawn as header, main and footer, with the globals it shows', async run(m) {
    const want = {
      '/': ['header:g-head', 'main:home-body', 'footer:g-foot'],
      '/Zeta': ['header:g-head', 'main:zeta-body', 'footer:g-foot'],
      '/about': ['header:g-head', 'main:about-body,about-more'],
      '/bare': ['main:g-head'],
    };
    for (const [path, parts] of Object.entries(want)) {
      const served = await m.loadSitePath(judgeSite(), path);
      assert.equal(served.status, 200, path);
      assert.deepEqual(landmarks(served.body), parts, path);
      const site = judgeSite();
      const slots = m.composePage(site, site.pages.find((/** @type {any} */ p) => p.path === path))
        .map((/** @type {any} */ part) => part.slot);
      assert.deepEqual(slots, parts.flatMap((part) => part.split(':')[1].split(',')
        .map(() => part.split(':')[0])), `composePage ${path}`);
    }
  } },
  { area: 'globals', name: 'unknown, repeated and malformed global slots are refused', run(m) {
    refuses(m, (s) => { s.globalSections.sidebar = body('side', 'Side'); }, 'global-slot');
    refuses(m, (s) => { s.globalSections = []; }, 'global-sections');
    refuses(m, (s) => { s.pages[0].globals = ['sidebar']; }, 'global-ref');
    refuses(m, (s) => { s.pages[0].globals = ['header', 'header']; }, 'global-ref');
    refuses(m, (s) => { delete s.globalSections.footer; s.pages[0].globals = ['footer']; }, 'global-ref');
    refuses(m, (s) => { s.pages[0].globals = 'header'; }, 'globals');
    refuses(m, (s) => { s.globalSections.footer.layout = null; }, 'layout');
  } },
  { area: 'globals', name: 'section ids are unique across the globals and sections a page shows', async run(m) {
    refuses(m, (s) => { s.pages[1].sections[0].id = 'g-head'; }, 'section-id');
    refuses(m, (s) => { s.pages[1].sections[0].id = 'g-foot'; }, 'section-id');
    refuses(m, (s) => { s.globalSections.footer.id = 'g-head'; }, 'section-id');
    refuses(m, (s) => { s.pages[2].sections[1].id = 'about-body'; }, 'section-id');
    refuses(m, (s) => { s.pages[4].globals = ['header']; }, 'section-id');
    for (const page of judgeSite().pages.filter((p) => !p.draft)) {
      const served = await m.loadSitePath(judgeSite(), page.path);
      const all = ids(served.body);
      assert.ok(all.length > 0, `${page.path} holds no ids`);
      assert.equal(new Set(all).size, all.length, `${page.path} repeats an id: ${all.join(' ')}`);
    }
  } },
];

/** @type {Check[]} */
export const SITEMAP_CHECKS = [
  { area: 'sitemap', name: '/sitemap.xml is valid XML of published, indexable pages in pathname order',
    async run(m) {
      const served = await m.loadSitePath(judgeSite(), '/sitemap.xml');
      assert.deepEqual([served.kind, served.status, served.headers],
        ['sitemap', 200, { 'content-type': 'application/xml; charset=utf-8' }]);
      assert.ok(served.body.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n'), 'an XML declaration first');
      assert.deepEqual(readSitemap(served.body), JUDGE_SITEMAP);
      assert.equal(served.body, m.buildSitemap(judgeSite()));
    } },
  { area: 'sitemap', name: '<loc> and <lastmod> are XML-escaped in the bytes', run(m) {
    const xml = m.buildSitemap(judgeSite());
    assert.ok(xml.includes(`<loc>${BASE}/a&amp;b&apos;c</loc>`), 'the & and \' in a path are escaped');
    assert.doesNotMatch(xml, /&(?!(amp|lt|gt|quot|apos);)/, 'no bare &');
    assert.equal(m.escapeXml(`<a href="x">&'`), '&lt;a href=&quot;x&quot;&gt;&amp;&apos;');
    const tricky = edited((s) => { s.pages[0].path = '/<x>"y"'; });
    assert.deepEqual(readSitemap(m.buildSitemap(tricky)).map((u) => u.loc).filter((l) => l?.includes('%3C')),
      [`${BASE}/%3Cx%3E%22y%22`]);
  } },
  { area: 'sitemap', name: 'drafts and noindex pages are left out, in a draft preview too', run(m) {
    const locs = (/** @type {string} */ xml) => readSitemap(xml).map((u) => u.loc);
    for (const drafts of [false, true]) {
      const answer = m.routeSite(judgeSite(), '/sitemap.xml', { drafts });
      assert.deepEqual(locs(answer.body), JUDGE_SITEMAP.map((u) => u.loc), `drafts ${drafts}`);
    }
    assert.deepEqual(m.sitemapPages(judgeSite()).map((/** @type {any} */ p) => p.id),
      ['zeta', 'home', 'about', 'quote', 'bare']);
    const none = edited((s) => { s.pages.forEach((/** @type {any} */ p, /** @type {number} */ i) => {
      if (i % 2) p.draft = true; else p.noindex = true; }); });
    assert.deepEqual(readSitemap(m.buildSitemap(none)), [], 'every page left out: an empty urlset');
  } },
  { area: 'sitemap', name: 'the same site writes the same bytes, and a broken site gets none', run(m) {
    const reversed = edited((s) => { s.pages.reverse(); });
    assert.equal(m.buildSitemap(reversed), m.buildSitemap(judgeSite()));
    assert.throws(() => m.buildSitemap(edited((s) => { s.baseUrl = 'http://judge.example'; })), /baseUrl/);
    assert.equal(m.routeSite(edited((s) => { s.pages[1].id = 'zeta'; }), '/sitemap.xml').status, 500);
  } },
];
