// Redirects are read as own data, once: no prototype supplies a redirect or a field, no getter or proxy trap runs,
// and a list that is not dense, or that a trap makes unreadable, is a finding, never a throw.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readSite, validateSite } from './site.js';
import { checkRedirects } from './site-redirects.js';
import { buildSitemap, sitemapPages } from './sitemap.js';
import { copyData } from './intent.js';
import { sitePath, siteOrigin } from './site-paths.js';

/** @returns {any} */
const site = (redirects) => ({
  type: 'site', id: 'site', baseUrl: 'https://example.test',
  pages: [{ id: 'home', path: '/', title: 'Home' }], redirects,
});
const codesAndPaths = (value) => validateSite(value).map(({ code, path }) => [code, path]);
/** Findings of checkRedirects called directly. @param {unknown} redirects */
function check(redirects) {
  /** @type {string[][]} */ const found = [];
  checkRedirects(redirects, 'https://example.test', new Set(['/']), (code, path) => { found.push([code, path]); });
  return found;
}
const MISSING = [['redirect-from', 'redirects.0.from'], ['redirect-to', 'redirects.0.to'],
  ['redirect-status', 'redirects.0.status']];

test('Object.prototype never supplies a redirect its from, to or status', () => {
  const proto = /** @type {any} */ (Object.prototype);
  try {
    proto.from = '/old';
    proto.to = '/';
    proto.status = 301;
    assert.deepEqual(codesAndPaths(site([{}])), MISSING);
    assert.deepEqual(codesAndPaths(site([{ from: '/x', to: '/' }])), [['redirect-status', 'redirects.0.status']]);
    assert.deepEqual(check([{}]), MISSING);
  } finally {
    delete proto.from;
    delete proto.to;
    delete proto.status;
  }
});

test('Array.prototype never fills a hole in the redirects', () => {
  const proto = /** @type {any} */ (Array.prototype);
  try {
    proto[0] = { from: '/old', to: '/', status: 301 };
    assert.deepEqual(check(new Array(1)), [['redirects', 'redirects']]);
  } finally {
    delete proto[0];
    proto.length = 0;
  }
  assert.equal(Array.prototype.length, 0);
});

test('a getter on a redirect never runs and reads as missing', () => {
  let calls = 0;
  const redirect = {
    get from() { calls++; return '/old'; },
    get to() { calls++; return '/'; },
    get status() { calls++; return 301; },
  };
  assert.deepEqual(check([redirect]), MISSING);
  const list = [];
  Object.defineProperty(list, 0, { get() { calls++; return { from: '/old', to: '/', status: 301 }; },
    enumerable: true });
  assert.deepEqual(check(list), [['redirect', 'redirects.0']]);
  assert.equal(calls, 0);
});

test('a hostile proxy is a finding, never a throw, and its get trap never runs', () => {
  let calls = 0;
  const trap = { get() { calls++; throw new Error('trap'); } };
  const good = { from: '/old', to: '/', status: 301 };
  assert.deepEqual(check(new Proxy([good], trap)), []);
  assert.deepEqual(check([new Proxy(good, trap)]), []);
  assert.equal(calls, 0);
  const deny = { getOwnPropertyDescriptor() { throw new Error('trap'); }, ownKeys() { throw new Error('trap'); } };
  assert.deepEqual(check(new Proxy([good], deny)), [['redirects', 'redirects']]);
  assert.deepEqual(check([new Proxy({}, deny)]), MISSING);
  const list = Proxy.revocable([good], {});
  const item = Proxy.revocable({}, {});
  list.revoke();
  item.revoke();
  assert.deepEqual(check(list.proxy), [['redirects', 'redirects']]);
  assert.deepEqual(check([item.proxy]), MISSING);
});

test('a sparse list, a stray key or a spoofed key list is no list, refused in O(n)', () => {
  const sparse = [];
  sparse.length = 1_000_000;
  const found = check(sparse);
  // One finding for the list, never one per hole: counted first, so a failure never diffs a million rows.
  assert.equal(found.length, 1);
  assert.deepEqual(found, [['redirects', 'redirects']]);
  const good = { from: '/old', to: '/', status: 301 };
  assert.deepEqual(check(Object.assign([good], { extra: good })), [['redirects', 'redirects']]);
  const spoof = new Proxy([good], { ownKeys: () => ['length', '4294967295'] });
  assert.deepEqual(check(spoof), [['redirects', 'redirects']]);
  assert.deepEqual(check([good]), []);
});

test('built-ins changed after the module loads are never called while redirects and pages are read', () => {
  const boom = () => { throw new Error('a built-in changed after load ran'); };
  /** @type {[object, string][]} */
  const swaps = [[Object, 'getOwnPropertyDescriptor'], [Object, 'hasOwn'], [Object, 'getPrototypeOf'],
    [Reflect, 'ownKeys'], [Reflect, 'apply'], [Array, 'isArray'], [Array.prototype, 'map'],
    [Array.prototype, 'sort'], [Array.prototype, 'includes'], [Set.prototype, 'has'], [Set.prototype, 'add'],
    [Map.prototype, 'has'], [Map.prototype, 'get'], [Map.prototype, 'set'], [globalThis, 'Number'],
    [globalThis, 'String']];
  const saved = swaps.map(([owner, key]) => Object.getOwnPropertyDescriptor(owner, key));
  const paths = new Set(['/']), found = [];
  const redirects = [{ from: '/a', to: '/b', status: 301 }, { from: '/b', to: '/', status: 308 }, { from: '/c' }];
  const pages = [{ id: 'home', path: '/' }, { id: 'hidden', path: '/x', noindex: true }];
  let listed;
  try {
    for (const [owner, key] of swaps) Object.defineProperty(owner, key, { value: boom, configurable: true });
    checkRedirects(redirects, 'https://example.test', paths, (code, path) => { found[found.length] = [code, path]; });
    listed = sitemapPages({ pages });
  } finally {
    for (let at = 0; at < swaps.length; at++) Reflect.defineProperty(swaps[at][0], swaps[at][1], saved[at]);
  }
  assert.deepEqual(found, [['redirect-to', 'redirects.2.to'], ['redirect-status', 'redirects.2.status'],
    ['redirect-chain', 'redirects.0.to']]);
  assert.deepEqual(listed, [pages[0]]);
});

test('Error changed after load is never called while a sitemap is built or refused', () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'Error');
  const Failure = Error, boom = () => { throw new Failure('a built-in changed after load ran'); };
  const base = { type: 'site', id: 'site', baseUrl: 'https://example.test' };
  const pages = [{ id: 'b', path: '/b', title: 'B' }, { id: 'a', path: '/a', title: 'A' }];
  /** @type {any[]} */ const out = [];
  try {
    Object.defineProperty(globalThis, 'Error', { value: boom, configurable: true });
    out[0] = buildSitemap({ ...base, pages });
    try {
      buildSitemap({ ...base, baseUrl: 'http://example.test', pages });
    } catch (error) {
      out[1] = error;
    }
  } finally {
    Reflect.defineProperty(globalThis, 'Error', /** @type {PropertyDescriptor} */ (saved));
  }
  assert.match(out[0], /example\.test\/a<\/loc><\/url>\n {2}<url><loc>https:\/\/example\.test\/b</);
  assert.ok(out[1] instanceof Error);
  assert.match(out[1].message, /baseUrl/);
});

// copyData, readSite and site-paths.js call these too, so they count, pass through, and the sitemap adds no call.
test('the array iterator and URL href and pathname changed after load are never called by the sitemap itself', () => {
  const { prototype: url } = URL, counts = { all: 0 };
  /** @type {[object, string | symbol, 'get' | 'value'][]} */
  const swaps = [[Array.prototype, Symbol.iterator, 'value'], [url, 'href', 'get'], [url, 'pathname', 'get']];
  const saved = swaps.map(([owner, key]) => /** @type {PropertyDescriptor} */ (
    Object.getOwnPropertyDescriptor(owner, key)));
  const pages = [{ id: 'c', path: '/c', title: 'C' }, { id: 'a', path: '/a', title: 'A' },
    { id: 'b', path: '/b', title: 'B' }];
  const site = { type: 'site', id: 'site', baseUrl: 'https://example.test', pages };
  const counted = (/** @type {() => void} */ body) => {
    const before = counts.all;
    try {
      for (let at = 0; at < swaps.length; at++) {
        const kind = swaps[at][2], real = saved[at][kind];
        const pass = function () { counts.all++; return Reflect.apply(real, this, []); };
        Object.defineProperty(swaps[at][0], swaps[at][1], { [kind]: pass, configurable: true });
      }
      body();
    } finally {
      for (let at = 0; at < swaps.length; at++) Reflect.defineProperty(swaps[at][0], swaps[at][1], saved[at]);
    }
    return counts.all - before;
  };
  let xml = '';
  const built = counted(() => { xml = buildSitemap(site); });
  const others = counted(() => {
    readSite(copyData(site, '', () => { throw new Error('copy'); }));
    siteOrigin('https://example.test');
    for (let at = 0; at < pages.length; at++) sitePath(pages[at].path);
  });
  assert.equal(built, others);
  assert.match(xml, /test\/a<\/loc><\/url>\n {2}<url><loc>https:\/\/example\.test\/b<\/loc><\/url>\n {2}<url><loc>h/);
});
