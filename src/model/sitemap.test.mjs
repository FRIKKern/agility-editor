import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateSite } from './site.js';
import { buildSitemap, escapeXml, sitemapPages } from './sitemap.js';

const HEAD = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'];
/** @returns {any} */
const site = (pages) => ({ type: 'site', id: 'site', baseUrl: 'https://example.test', pages, redirects: [] });

test('lists published, indexable pages in pathname order with escaped loc and lastmod', () => {
  const pages = [
    { id: 'archive', path: "/a&b'c", title: 'Archive', lastmod: '2026-12-08' },
    { id: 'home', path: '/', title: 'Home' },
    { id: 'private', path: '/private', title: 'Private', noindex: true },
    { id: 'soon', path: '/soon', title: 'Soon', draft: true },
    { id: 'start', path: '/z/../A', title: 'Start', noindex: false, draft: false, lastmod: '2026-12-08T09:30:00Z' },
    { id: 'tags', path: '/<tag>"', title: 'Tags' },
    { id: 'norsk', path: '/blåbær', title: 'Norsk' },
  ];
  const value = site(pages);
  const before = structuredClone(value);
  const xml = [...HEAD,
    '  <url><loc>https://example.test/</loc></url>',
    '  <url><loc>https://example.test/%3Ctag%3E%22</loc></url>',
    '  <url><loc>https://example.test/A</loc><lastmod>2026-12-08T09:30:00Z</lastmod></url>',
    '  <url><loc>https://example.test/a&amp;b&apos;c</loc><lastmod>2026-12-08</lastmod></url>',
    '  <url><loc>https://example.test/bl%C3%A5b%C3%A6r</loc></url>',
    '</urlset>', ''].join('\n');
  assert.equal(buildSitemap(value), xml);
  assert.equal(buildSitemap(site([...pages].reverse())), xml);
  assert.deepEqual(value, before);
  assert.deepEqual(sitemapPages(value).map(({ id }) => id), ['archive', 'home', 'start', 'tags', 'norsk']);
});

test('escapes every XML special character', () => {
  assert.equal(escapeXml(`<a href="x">&'</a>`), '&lt;a href=&quot;x&quot;&gt;&amp;&apos;&lt;/a&gt;');
});

test('writes an empty urlset when no page is listed', () => {
  const value = site([{ id: 'home', path: '/', title: 'Home', draft: true }, { id: 'x', path: '/x', title: 'X',
    noindex: true }]);
  assert.equal(buildSitemap(value), [...HEAD, '</urlset>', ''].join('\n'));
});

test('throws with the first finding for a site it cannot read', () => {
  const value = { ...site([{ id: 'home', path: '/', title: 'Home' }]), baseUrl: 'http://example.test',
    redirects: [{ from: '/old', to: '/old', status: 301 }] };
  const [finding] = validateSite(value);
  assert.equal(finding.code, 'base-url');
  assert.throws(() => buildSitemap(value), { message: `baseUrl: ${finding.message}`, cause: finding });
  assert.throws(() => buildSitemap(null), { message: 'site: a site is a plain object' });
});

test('never lists a page whose path resolves to another host', () => {
  const value = site([{ id: 'home', path: '/', title: 'Home' }, { id: 'away', path: '/a/..//other.test/page',
    title: 'Away' }]);
  assert.throws(() => buildSitemap(value), { cause: { code: 'page-path', path: 'pages.1.path',
    message: 'a page path starts with one / and has no query, fragment or space' } });
});
