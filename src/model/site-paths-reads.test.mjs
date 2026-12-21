import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import * as typed from './site-paths.js';

// Hostile input is the point, so the declared types do not apply here.
const { redirectTarget, requestPath, siteOrigin, sitePath } = /** @type {any} */ (typed);

const ORIGIN = 'https://example.test';
const PATHS = ['/', '/old/../news', '/a%2e%2e/b', '/blåbær', '', 'news', '/news?old', '/news#top', '//news',
  '/news now', '/a\\b', '/a\u0000', '/a/..//other.test/page', '/.//x'];
const REQUESTS = ['/news?old=1#top', '/news#top?x', '?next=/news', '//other.test/news', '/a/..//other.test/page?x=1'];
const ORIGINS = ['https://example.test', 'https://EXAMPLE.test:8443', 'https://example.test/',
  'https://example.test:443', 'http://example.test', 'https://a b.test'];
const TARGETS = ['/news', '/a/../b?x=1#top', '//other.test', 'https://example.test/kept', 'http://other.test/x',
  'HTTPS://EXAMPLE.TEST/up', 'ftp://example.test/x', 'news', '/a b', '/x/..//other.test'];

/** Every path, request, origin and target read, as the module answers them (URLs left as they are). */
function run() {
  /** @type {any[]} */ const out = [];
  /** @param {any} value */ const put = (value) => Object.defineProperty(out, out.length, /** @type {any} */
    ({ __proto__: null, value, writable: true, enumerable: true, configurable: true }));
  for (let i = 0; i < PATHS.length; i += 1) put(sitePath(PATHS[i]));
  for (let i = 0; i < REQUESTS.length; i += 1) put(requestPath(REQUESTS[i]));
  for (let i = 0; i < ORIGINS.length; i += 1) put(siteOrigin(ORIGINS[i]));
  for (let i = 0; i < TARGETS.length; i += 1) {
    put(redirectTarget(TARGETS[i], ORIGIN));
    put(redirectTarget(TARGETS[i], undefined));
    put(redirectTarget(TARGETS[i], null));
  }
  return out;
}

/** The answers as plain data, read once nothing is planted. @param {any} answers */
const plain = (answers) => answers === null || typeof answers !== 'object' ? answers
  : Array.isArray(answers) ? answers.map(plain)
    : answers.url instanceof URL ? { href: answers.url.href, local: answers.local } : answers;

const CLEAN = plain(run());

/** Calls `body`, answering what it threw as `{ threw }`, so a test can assert it never throws.
 * @param {() => any} body */
const attempt = (body) => { try { return body(); } catch (error) { return { threw: String(error) }; } };

/** Data descriptors for each of `values`. @param {any} values */
function data(values) {
  /** @type {Record<PropertyKey, PropertyDescriptor>} */ const descriptors = {};
  for (const key of Reflect.ownKeys(values)) {
    descriptors[/** @type {any} */ (key)] = /** @type {PropertyDescriptor} */
      ({ __proto__: null, value: values[key], writable: true, enumerable: false, configurable: true });
  }
  return descriptors;
}

/** Runs `body` with each of `descriptors` planted on its object, then puts back what they replaced. Only indexed
 * reads run while they are planted, as a member they replace would end the test's own loops.
 * @param {[any, Record<PropertyKey, PropertyDescriptor>][]} plants @param {() => any} body */
function planted(plants, body) {
  const length = { __proto__: null, ...Object.getOwnPropertyDescriptor(Array.prototype, 'length') };
  /** @type {any[]} */ const targets = [], keys = [], adds = [], before = [];
  for (const [target, descriptors] of plants) {
    for (const key of Reflect.ownKeys(descriptors)) {
      targets.push(target);
      keys.push(key);
      // Null-prototype descriptors, so a planted `value`, `get` or `set` never answers for them.
      adds.push({ __proto__: null, ...descriptors[/** @type {any} */ (key)] });
      const was = Object.getOwnPropertyDescriptor(target, key);
      before.push(was && { __proto__: null, ...was });
    }
  }
  const count = targets.length;
  let result;
  try {
    for (let i = 0; i < count; i += 1) Object.defineProperty(targets[i], keys[i], adds[i]);
    result = attempt(body);
  } finally {
    for (let i = count - 1; i >= 0; i -= 1) {
      delete targets[i][keys[i]];
      if (before[i]) Object.defineProperty(targets[i], keys[i], before[i]);
    }
    Object.defineProperty(Array.prototype, 'length', /** @type {PropertyDescriptor} */ (length));
  }
  equal(Array.prototype.length, 0);
  return plain(result);
}

test('the clean answers are the paths\' own', () => {
  deepEqual(CLEAN.slice(0, 4), ['/', '/news', '/a%2e%2e/b', '/bl%C3%A5b%C3%A6r']);
  deepEqual(CLEAN.slice(4, PATHS.length), Array(PATHS.length - 4).fill(null));
  deepEqual(CLEAN.slice(PATHS.length, PATHS.length + 5), ['/news', '/news', null, null, null]);
  deepEqual(CLEAN.slice(PATHS.length + 5, PATHS.length + 11),
    ['https://example.test', 'https://example.test:8443', null, null, null, null]);
  const at = PATHS.length + 11;
  deepEqual(CLEAN.slice(at, at + 3), [{ href: 'https://example.test/news', local: '/news' }, null, null]);
  deepEqual(CLEAN[at + 9], { href: 'https://example.test/kept', local: '/kept' });
  deepEqual(CLEAN[at + 10], { href: 'https://example.test/kept', local: null });
  deepEqual(CLEAN[at + 12], { href: 'http://other.test/x', local: null });
  deepEqual(CLEAN[at + 15], { href: 'https://example.test/up', local: '/up' });
  deepEqual(CLEAN.slice(at + 18), Array(CLEAN.length - at - 18).fill(null));
});

test('replaced RegExp members match and split nothing', () => {
  deepEqual(planted([[RegExp.prototype, data({ exec: () => null, test: () => false,
    [Symbol.split]: () => ['/planted'], [Symbol.match]: () => null, [Symbol.search]: () => -1 })]], run), CLEAN);
  deepEqual(planted([[RegExp.prototype, data({ exec: () => ['x'], test: () => true })]], run), CLEAN);
});

test('replaced String members change no slash, case or part', () => {
  deepEqual(planted([[String.prototype, data({ startsWith: () => true, toLowerCase: () => 'planted',
    split: () => ['/planted'], slice: () => '/planted', [Symbol.iterator]: function* () { yield 'x'; } })]], run),
  CLEAN);
  deepEqual(planted([[String.prototype, data({ startsWith: () => false })]], run), CLEAN);
});

test('a replaced global URL, or replaced URL getters, parse no other address or part', () => {
  class Planted { static parse() { return { pathname: '/planted', origin: ORIGIN, protocol: 'https:' }; } }
  deepEqual(planted([[globalThis, data({ URL: Planted })]], run), CLEAN);
  deepEqual(planted([[URL, data({ parse: () => null })]], run), CLEAN);
  const thrower = () => { throw new Error('planted'); };
  /** @type {Record<PropertyKey, PropertyDescriptor>} */ const getters = {};
  for (const key of ['pathname', 'origin', 'protocol']) getters[key] = { get: thrower, configurable: true };
  deepEqual(planted([[URL.prototype, getters]], run), CLEAN);
  deepEqual(planted([[URL.prototype, data({ pathname: '/planted', origin: ORIGIN, protocol: 'https:' })]], run),
    CLEAN);
});

test('setters on Object.prototype see no target', () => {
  const thrower = () => { throw new Error('planted'); };
  /** @type {Record<PropertyKey, PropertyDescriptor>} */ const setters = {};
  for (const key of ['url', 'local']) {
    setters[key] = { get: thrower, set: thrower, enumerable: false, configurable: true };
  }
  const got = planted([[Object.prototype, setters]], () => {
    const target = redirectTarget('/a/../news', ORIGIN);
    return [Object.getOwnPropertyDescriptor(target, 'local')?.value,
      Object.getOwnPropertyDescriptor(target, 'url')?.value instanceof URL];
  });
  deepEqual(got, ['/news', true]);
});

test('a hostile or revoked proxy, or an object, as a value or origin is refused as data, and no trap runs', () => {
  let traps = 0;
  const handler = new Proxy({}, { get() { traps += 1; return () => { throw new Error('trap'); }; } });
  const hostile = new Proxy({}, handler);
  const r = Proxy.revocable({}, {});
  r.revoke();
  let coerced = 0;
  const spelled = { toString() { coerced += 1; return ORIGIN; }, valueOf() { coerced += 1; return ORIGIN; } };
  for (const input of [hostile, r.proxy, spelled, Symbol('x'), 7n]) {
    for (const read of [sitePath, requestPath, siteOrigin]) equal(attempt(() => read(input)), null);
    equal(attempt(() => redirectTarget(input, ORIGIN)), null);
    equal(attempt(() => redirectTarget('/news', input)), null);
    equal(attempt(() => redirectTarget('https://example.test/news', input)), null);
  }
  equal(traps, 0);
  equal(coerced, 0);
});

test('loaded where no URL exists, as the embed packager does, the module loads and every answer is null', async () => {
  const saved = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(globalThis, 'URL'));
  /** @type {any} */ let bare;
  try {
    delete (/** @type {any} */ (globalThis)).URL;
    // @ts-expect-error: the query gives a second instance of the module, which tsc does not resolve.
    bare = await import('./site-paths.js?no-url');
  } finally {
    Object.defineProperty(globalThis, 'URL', saved);
  }
  const answers = [bare.sitePath('/news'), bare.requestPath('/news?x'), bare.siteOrigin(ORIGIN),
    bare.redirectTarget('/news', ORIGIN), bare.redirectTarget('https://example.test/news', undefined)];
  deepEqual(answers, [null, null, null, null, null]);
  equal(sitePath('/news'), '/news');
});
