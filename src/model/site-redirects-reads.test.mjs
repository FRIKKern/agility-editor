// Redirects are read as own data, once: no prototype supplies a redirect or a field, no getter or proxy trap runs,
// and a list that is not dense, or that a trap makes unreadable, is a finding, never a throw.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateSite } from './site.js';
import { checkRedirects } from './site-redirects.js';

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
