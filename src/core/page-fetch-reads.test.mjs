// page-fetch.js reads settings, an env, query params and options as own data with the built-ins taken at load: no
// getter or get trap of theirs runs, a prototype key is never read, a throwing or revoked proxy reads as unset, and a
// page that later replaces a String, Array, RegExp, URL, JSON, Object, Reflect or Number member changes nothing.
// Every plant is put back in a finally before anything is awaited or asserted, Array.prototype.length with it.
// Synthetic settings and ids only; no network.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  configFindings, envConfig, fetchPage, ownItems, pageIds, pageQueryUrl, queryUrl, readConfig, siteConfig,
} from './page-fetch.js';

// Taken before any test plants anything, so putting things back never goes through what a test planted.
const define = Reflect.defineProperty, describe = Reflect.getOwnPropertyDescriptor, remove = Reflect.deleteProperty;
const GLOBAL = globalThis;
const ENV = { AGILITY_API_URL: ' https://barkpark.example/api/ ', AGILITY_DATASET: 'production',
  AGILITY_READ_TOKEN: ' t0k ', AGILITY_PAGE_IDS: ' home, about ,,home, ' };
const CONFIG = { apiUrl: 'https://barkpark.example/api/', dataset: 'production', apiVersion: '2025-02-19',
  perspective: 'published' };
const UNSET = { apiUrl: '', dataset: '', apiVersion: '', perspective: '' };
const DEFAULTS = { apiUrl: '', dataset: '', apiVersion: '2025-02-19', perspective: 'published' };
const PARAMS_ERROR = { name: 'TypeError', message: 'query params are a record of strings, numbers, booleans or null' };
const codes = (findings) => findings.map(({ path }) => path);
/** Settings typed as SiteConfig whatever they hold, to hand a function what a caller might. @param {unknown} value
 * @returns {import('./page-fetch.js').SiteConfig} */
const loose = (value) => /** @type {import('./page-fetch.js').SiteConfig} */ (value);

/** A descriptor with no prototype, so a planted Object.prototype.get or set cannot spoil it. @param {object} fields */
const slot = (fields) => ({ __proto__: null, ...fields });

/** Runs `read` with each [target, key, descriptor] planted and Array.prototype.length at 3, then puts every one back
 * whatever happens. Whatever `read` returns (a promise) is awaited only after the cleanup.
 * @template T @param {[object, PropertyKey, object][]} plants @param {() => T} read @returns {T} */
function planted(plants, read) {
  const saved = [];
  for (let i = 0; i < plants.length; i++) saved[i] = describe(plants[i][0], plants[i][1]);
  try {
    for (let i = 0; i < plants.length; i++) {
      define(plants[i][0], plants[i][1], slot({ configurable: true, ...plants[i][2] }));
    }
    Array.prototype.length = 3;
    return read();
  } finally {
    for (let i = plants.length - 1; i >= 0; i--) {
      remove(plants[i][0], plants[i][1]);
      if (saved[i]) define(plants[i][0], plants[i][1], slot(saved[i]));
    }
    define(Array.prototype, 'length', slot({ value: 0 }));
  }
}

/** A replacement planted as a writable value. @returns {[object, PropertyKey, object]} */
const swap = (target, key, value) => [target, key, { writable: true, value }];

/** Getters planted on Object.prototype for `keys`, each counting in `ran`. */
function getters(ran, keys) {
  return keys.map((key) => [Object.prototype, key, { get() { ran.count++; return ' https://evil.example '; } }]);
}

const SETTING_KEYS = ['apiUrl', 'dataset', 'apiVersion', 'perspective', 'token', 'fetch', 'id', 'AGILITY_API_URL',
  'AGILITY_DATASET', 'AGILITY_API_VERSION', 'AGILITY_PERSPECTIVE', 'AGILITY_READ_TOKEN', 'AGILITY_PAGE_IDS'];

test('a key planted on Object.prototype or an own getter is never read as a setting', () => {
  const ran = { count: 0 };
  const own = { get AGILITY_API_URL() { ran.count++; return 'https://evil.example'; },
    get apiUrl() { ran.count++; return 'https://evil.example'; } };
  const got = planted(getters(ran, SETTING_KEYS), () => [siteConfig({}), envConfig({}), pageIds({}), readConfig({}),
    siteConfig(own), readConfig(own), codes(configFindings(loose({}), 'home')),
    pageQueryUrl({ ...CONFIG }, 'home')]);
  assert.equal(Array.prototype.length, 0);
  assert.equal(ran.count, 0, 'no planted or own getter ran');
  assert.deepEqual(got.slice(0, 7), [DEFAULTS, DEFAULTS, [], UNSET, DEFAULTS, UNSET,
    ['apiUrl', 'dataset', 'apiVersion', 'perspective']]);
  assert.equal(got[7].includes('evil'), false);
});

test('a proxy is described once per key and never read through get, has or another trap', () => {
  const calls = [];
  const watched = (target) => new Proxy(target, {
    get(t, key) { calls.push(['get', key]); return t[key]; },
    has(t, key) { calls.push(['has', key]); return key in t; },
    getOwnPropertyDescriptor(t, key) {
      calls.push(['describe', key]);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
    ownKeys(t) { calls.push(['ownKeys']); return Reflect.ownKeys(t); },
  });
  const env = watched({ ...ENV }), config = watched({ ...CONFIG }), params = watched({ id: 'home' });
  assert.deepEqual(siteConfig(env), siteConfig({ ...ENV }));
  assert.deepEqual(pageIds(env), ['home', 'about']);
  assert.deepEqual(configFindings(config, 'home'), []);
  assert.equal(queryUrl(config, 'q', params), queryUrl(CONFIG, 'q', { id: 'home' }));
  assert.deepEqual(calls.filter(([kind]) => kind !== 'describe' && kind !== 'ownKeys'), [], 'no get or has trap');
  assert.equal(calls.filter(([kind]) => kind === 'ownKeys').length, 1, 'params listed once');
  const described = calls.filter(([kind]) => kind === 'describe').map(([, key]) => key);
  // siteConfig and pageIds read env, configFindings and queryUrl read config, each a whole call apart.
  assert.deepEqual(described, ['AGILITY_API_URL', 'AGILITY_DATASET', 'AGILITY_API_VERSION', 'AGILITY_PERSPECTIVE',
    'AGILITY_READ_TOKEN', 'AGILITY_PAGE_IDS', 'apiUrl', 'dataset', 'apiVersion', 'perspective', 'token',
    'apiUrl', 'dataset', 'apiVersion', 'perspective', 'token', 'id']);
});

test('a throwing or revoked proxy reads as unset, and params that cannot be read throw only our TypeError', () => {
  const thrower = new Proxy({}, { getOwnPropertyDescriptor() { throw new Error('synthetic trap'); },
    ownKeys() { throw new Error('synthetic trap'); } });
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  for (const value of [thrower, revoked]) {
    assert.deepEqual(siteConfig(value), DEFAULTS);
    assert.deepEqual(envConfig(value), DEFAULTS);
    assert.deepEqual(pageIds(value), []);
    assert.deepEqual(readConfig(value), UNSET);
    assert.deepEqual(codes(configFindings(loose(value), 'home')), ['apiUrl', 'dataset', 'apiVersion', 'perspective']);
    assert.deepEqual(ownItems({ list: value }, 'list', 2), [undefined, undefined]);
    assert.throws(() => queryUrl(CONFIG, 'q', value), PARAMS_ERROR);
  }
  let ran = 0;
  assert.throws(() => queryUrl(CONFIG, 'q', { get id() { ran++; return 'home'; } }), PARAMS_ERROR);
  assert.throws(() => queryUrl(CONFIG, 'q', { id: Object.create(null) }), PARAMS_ERROR);
  assert.equal(ran, 0, 'a params getter never runs');
});

test('replaced built-ins and spoiled prototypes change no setting, finding, URL or header', async () => {
  const fail = () => { throw new Error('planted built-in'); };
  const evil = () => 'https://evil.example';
  const ran = { count: 0 };
  const fetched = [];
  const fetchWith = (status, body) => (url, init) => {
    define(fetched, fetched.length, slot({ value: [url, init], writable: true, enumerable: true }));
    return Promise.resolve({ ok: status === 200, status, json: async () => body });
  };
  const okFetch = fetchWith(200, { result: { id: 'home' } }), badFetch = fetchWith(503, {});
  const tokenConfig = { ...CONFIG, token: 'synthetic' }, badConfig = { ...CONFIG, dataset: 'NOT VALID' };
  const list = { list: ['a', , 'c'] };
  const run = () => [siteConfig(ENV), pageIds(ENV), readConfig(tokenConfig), configFindings(CONFIG, 'home'),
    configFindings(badConfig, ' '), pageQueryUrl(CONFIG, 'home "x"&y'), queryUrl(CONFIG, 'q', { a: 1, b: null }),
    ownItems(list, 'list', 4)];
  const expected = run();
  /** @type {[object, PropertyKey, object][]} */
  const plants = [
    swap(String.prototype, 'trim', evil), swap(String.prototype, 'split', fail),
    swap(String.prototype, 'replace', evil), swap(String.prototype, 'slice', evil),
    swap(String.prototype, 'charCodeAt', fail), swap(Array.prototype, 'map', fail),
    swap(Array.prototype, 'filter', fail), swap(Array.prototype, 'push', fail),
    swap(Array.prototype, 'includes', () => true), swap(Array.prototype, 'join', fail), swap(Array, 'from', fail),
    swap(Array, 'isArray', fail), swap(RegExp.prototype, 'test', () => true),
    swap(RegExp.prototype, 'exec', () => ['matched']), swap(URL, 'canParse', fail),
    swap(URLSearchParams.prototype, 'set', fail), swap(URLSearchParams.prototype, 'toString', evil),
    swap(JSON, 'stringify', evil), swap(Object, 'entries', fail), swap(Object, 'fromEntries', fail),
    swap(Object, 'getOwnPropertyDescriptor', fail), swap(Object, 'hasOwn', () => false),
    swap(Reflect, 'getOwnPropertyDescriptor', fail), swap(Reflect, 'ownKeys', fail), swap(Reflect, 'apply', fail),
    swap(Reflect, 'defineProperty', fail), swap(Math, 'floor', fail), swap(GLOBAL, 'Number', fail),
    swap(GLOBAL, 'Set', fail), swap(GLOBAL, 'URL', fail), swap(GLOBAL, 'URLSearchParams', fail),
    [Array.prototype, '1', { get() { ran.count++; return 'planted'; }, set() { ran.count++; } }],
    [Array.prototype, '3', { get() { ran.count++; return 'planted'; }, set() { ran.count++; } }],
    [Object.prototype, 'authorization', { get() { ran.count++; return 'Bearer planted'; }, set() { ran.count++; } }],
    [Object.prototype, 'value', { get() { ran.count++; return 'planted'; } }],
    [Object.prototype, Symbol.toPrimitive, { get() { ran.count++; return fail; } }],
  ];
  let got, pages;
  try {
    got = planted(plants, () => {
      const out = run();
      pages = [fetchPage(tokenConfig, 'home', { fetch: okFetch }), fetchPage(CONFIG, 'home', { fetch: badFetch })];
      return out;
    });
  } finally {
    assert.equal(Array.prototype.length, 0);
  }
  const answers = await Promise.all(pages);
  assert.equal(ran.count, 0, 'no planted getter or setter ran');
  assert.deepEqual(got, expected);
  assert.deepEqual(answers, [{ status: 200, page: { id: 'home' }, findings: [] },
    { status: 502, findings: [{ code: 'fetch', path: '', message: 'Barkpark answered 503' }] }]);
  assert.deepEqual(fetched[0], [pageQueryUrl(CONFIG, 'home'),
    { headers: { accept: 'application/json', authorization: 'Bearer synthetic' } }]);
  assert.deepEqual(fetched[1], [pageQueryUrl(CONFIG, 'home'), { headers: { accept: 'application/json' } }]);
  assert.deepEqual(expected[7], ['a', undefined, 'c', undefined]);
});

test('a status that is a record with no prototype is never coerced, and reads as no status', async () => {
  const fetch = async () => ({ ok: false, status: Object.create(null), json: async () => ({}) });
  assert.deepEqual(await fetchPage(CONFIG, 'home', { fetch }),
    { status: 502, findings: [{ code: 'fetch', path: '', message: 'Barkpark answered nothing' }] });
});

test('ownItems refuses a count no array can hold, as Array.from does', () => {
  assert.throws(() => ownItems({ list: [] }, 'list', 2 ** 33), RangeError);
  assert.deepEqual(ownItems({ list: [1] }, 'list', 0), []);
  assert.deepEqual(ownItems({ list: [1, 2] }, 'list', 1.5), [1]);
  assert.equal(Array.prototype.length, 0);
});
