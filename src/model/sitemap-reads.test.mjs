// The sitemap reads pages, the origin, paths and dates as own data, once: no prototype supplies a page, a field or
// the origin, no getter or proxy trap runs, and sitemapPages never throws.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSitemap, sitemapPages } from './sitemap.js';

const HEAD = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'];
const xml = (...urls) => [...HEAD, ...urls, '</urlset>', ''].join('\n');
/** @param {any[]} [pages] @returns {any} */
const site = (pages = [{ id: 'home', path: '/', title: 'Home' }]) => ({
  type: 'site', id: 'site', baseUrl: 'https://example.test', pages, redirects: [],
});
const PATH = 'a page path starts with one / and has no query, fragment or space';
const HOME = '  <url><loc>https://example.test/</loc></url>';

/** Runs `body` with `fields` on Object.prototype, and always takes them off again. @param {Record<string, unknown>}
 * fields @param {() => void} body */
function polluted(fields, body) {
  const proto = /** @type {any} */ (Object.prototype);
  try {
    Object.assign(proto, fields);
    body();
  } finally {
    for (const key of Object.keys(fields)) delete proto[key];
  }
}

test('Object.prototype never adds a lastmod or hides a page as a draft or noindex', () => {
  polluted({ lastmod: '2026-01-01' }, () => assert.equal(buildSitemap(site()), xml(HOME)));
  polluted({ draft: true }, () => assert.equal(buildSitemap(site()), xml(HOME)));
  polluted({ noindex: true }, () => assert.equal(buildSitemap(site()), xml(HOME)));
  polluted({ draft: true, noindex: true }, () => assert.equal(sitemapPages(site()).length, 1));
});

test('Object.prototype never supplies the origin, the pages or a page path', () => {
  const { baseUrl, ...noOrigin } = site();
  polluted({ baseUrl: 'https://other.test' }, () => assert.throws(() => buildSitemap(noOrigin), {
    message: 'baseUrl: baseUrl is an HTTPS origin without a trailing slash',
    cause: { code: 'base-url', path: 'baseUrl', message: 'baseUrl is an HTTPS origin without a trailing slash' } }));
  const { pages, ...noPages } = site();
  polluted({ pages: [{ id: 'away', path: '/away', title: 'Away' }] }, () => {
    // An object on Object.prototype at a key site.js reads is refused before readSite looks there.
    const message = 'a site is JSON data: Object.prototype holds pages';
    assert.throws(() => buildSitemap(noPages), { message: `site: ${message}`,
      cause: { code: 'site-data', path: '', message } });
    assert.deepEqual(sitemapPages(noPages), []);
  });
  polluted({ path: '/away' }, () => assert.throws(() => buildSitemap(site([{ id: 'home', title: 'Home' }])), {
    message: `pages.0.path: ${PATH}`, cause: { code: 'page-path', path: 'pages.0.path', message: PATH } }));
  assert.equal(buildSitemap(site()), xml(HOME));
});

test('Array.prototype never fills a hole in the pages', () => {
  const proto = /** @type {any} */ (Array.prototype);
  try {
    proto[0] = { id: 'away', path: '/away', title: 'Away' };
    assert.deepEqual(sitemapPages({ pages: new Array(1) }), []);
  } finally {
    delete proto[0];
    proto.length = 0;
  }
  assert.equal(Array.prototype.length, 0);
});

test('a getter on a page never runs, and a page whose draft or noindex is unreadable is not listed', () => {
  let calls = 0;
  const draft = { id: 'a', path: '/a', title: 'A', get draft() { calls++; return false; } };
  const noindex = { id: 'b', path: '/b', title: 'B', get noindex() { calls++; return false; } };
  const home = { id: 'home', path: '/', title: 'Home' };
  assert.deepEqual(sitemapPages({ pages: [draft, noindex, home] }), [home]);
  const value = { get pages() { calls++; return [home]; } };
  assert.deepEqual(sitemapPages(value), []);
  assert.equal(calls, 0);
});

test('sitemapPages never throws on a hostile proxy or a value that is not a site', () => {
  let calls = 0;
  const trap = { get() { calls++; throw new Error('trap'); } };
  const home = { id: 'home', path: '/', title: 'Home' };
  assert.deepEqual(sitemapPages(new Proxy({ pages: [home] }, trap)), [home]);
  assert.deepEqual(sitemapPages({ pages: new Proxy([home], trap) }), [home]);
  assert.equal(calls, 0);
  const deny = { getOwnPropertyDescriptor() { throw new Error('trap'); } };
  assert.deepEqual(sitemapPages(new Proxy({ pages: [home] }, deny)), []);
  assert.deepEqual(sitemapPages({ pages: [new Proxy(home, deny)] }), []);
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  for (const value of [null, undefined, 1, 'site', revoked.proxy, { pages: revoked.proxy }, { pages: [null, 1] }]) {
    assert.deepEqual(sitemapPages(/** @type {any} */ (value)), []);
  }
});

test('a getter on Object.prototype never runs while the sitemap reads the site, and is a finding', () => {
  const proto = /** @type {any} */ (Object.prototype);
  let calls = 0;
  const getter = () => { calls++; throw new Error('getter'); };
  const { baseUrl, ...noOrigin } = site();
  for (const key of ['baseUrl', 'lastmod', 'draft', 'noindex', 'redirects', 'globalSections', 'title']) {
    const message = `a site is JSON data: Object.prototype holds ${key}`;
    try {
      Object.defineProperty(proto, key, { get: getter, configurable: true });
      for (const value of [noOrigin, site()]) {
        assert.throws(() => buildSitemap(value), { message: `site: ${message}`,
          cause: { code: 'site-data', path: '', message } }, key);
      }
    } finally {
      delete proto[key];
    }
  }
  assert.equal(calls, 0);
  assert.equal(buildSitemap(site()), xml(HOME));
});

test('a proxy trap that plants a getter on Object.prototype while the site is copied never sees it run', () => {
  const proto = /** @type {any} */ (Object.prototype);
  let calls = 0;
  const planting = new Proxy(site(), {
    ownKeys(target) {
      Object.defineProperty(proto, 'lastmod', { get() { calls++; return '2026-01-01'; }, configurable: true });
      return Reflect.ownKeys(target);
    },
  });
  try {
    assert.throws(() => buildSitemap(planting), { cause: { code: 'site-data', path: '',
      message: 'a site is JSON data: Object.prototype holds lastmod' } });
  } finally {
    delete proto.lastmod;
  }
  assert.equal(calls, 0);
});

/** What `body` throws while counting getters sit on Object.prototype at `keys`, each taken off again before any
 * assertion reads the error. @param {string[]} keys @param {() => unknown} body */
function thrownUnder(keys, body) {
  const proto = /** @type {any} */ (Object.prototype);
  const counted = { calls: 0, error: /** @type {any} */ (null) };
  try {
    for (const key of keys) {
      Object.defineProperty(proto, key, { get() { counted.calls++; throw new Error(key); }, configurable: true });
    }
    body();
  } catch (error) {
    counted.error = error;
  } finally {
    for (const key of keys) delete proto[key];
  }
  return counted;
}
const UNCOPIED = { code: 'site-data', path: '', message: 'a site is JSON data: a site is JSON data' };

test('a site it cannot copy is a finding, and no getter on Object.prototype runs while it is made', () => {
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const { calls, error } = thrownUnder(['path', 'message'], () => buildSitemap(revoked.proxy));
  assert.equal(calls, 0);
  assert.ok(error instanceof Error);
  assert.deepEqual(error.cause, UNCOPIED);
  assert.equal(error.message, `site: ${UNCOPIED.message}`);
});

test('a trap that plants a getter on Object.prototype and then throws never sees it run', () => {
  const proto = /** @type {any} */ (Object.prototype);
  const counted = { calls: 0, error: /** @type {any} */ (null) };
  const planting = new Proxy(site(), {
    ownKeys() {
      Object.defineProperty(proto, 'path', { get() { counted.calls++; throw new Error('path'); }, configurable: true });
      throw new Error('trap');
    },
  });
  try {
    buildSitemap(planting);
  } catch (error) {
    counted.error = error;
  } finally {
    delete proto.path;
  }
  assert.equal(counted.calls, 0);
  assert.ok(counted.error instanceof Error);
  assert.deepEqual(counted.error.cause, UNCOPIED);
});

test('a get or set on Object.prototype never runs while pages are listed: descriptors have no prototype', () => {
  const proto = /** @type {any} */ (Object.prototype);
  const counted = { calls: 0, pages: /** @type {unknown} */ (null), xml: '' };
  const count = () => { counted.calls++; return undefined; };
  const pages = [{ id: 'home', path: '/', title: 'Home' }, { id: 'about', path: '/about', title: 'About' }];
  try {
    Object.defineProperty(proto, 'get', { get: count, configurable: true });
    Object.defineProperty(proto, 'set', { get: count, configurable: true });
    counted.pages = sitemapPages(site(pages));
    counted.xml = buildSitemap(site(pages));
  } finally {
    delete proto.get;
    delete proto.set;
  }
  assert.equal(counted.calls, 0);
  assert.deepEqual(counted.pages, pages);
  assert.equal(counted.xml, xml(HOME, '  <url><loc>https://example.test/about</loc></url>'));
});
