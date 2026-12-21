// site-fetch.js reads with the built-ins taken at load: a page that later replaces a RegExp, Array, Object or String
// member, or plants one on a prototype, changes no check, leaks nothing into a request and never makes fetchSite
// reject; siteQueryUrl runs no getter and throws only its own TypeError. Every plant is put back before anything is
// awaited or asserted, and Array.prototype's length with it. Synthetic settings and ids only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchSite, ownList, siteQueryUrl } from './site-fetch.js';

// Taken before any test plants anything, so putting things back never goes through what a test planted.
const define = Reflect.defineProperty, describe = Reflect.getOwnPropertyDescriptor, remove = Reflect.deleteProperty;
const ARRAY_LENGTH = Array.prototype.length, GLOBAL = globalThis;
const CONFIG = { apiUrl: 'https://barkpark.example/api', dataset: 'production', apiVersion: '2025-02-19',
  perspective: 'published' };
const URL_START = 'https://barkpark.example/api/v2025-02-19/data/query/production?query=';
const ID_FINDING = { code: 'config', path: 'id',
  message: 'a site id is a Barkpark document id: letters, digits, ., _ and -, at most 128' };
const DATASET_FINDING = { code: 'config', path: 'dataset',
  message: 'AGILITY_DATASET is lowercase letters, digits, _ and -' };
const URL_ERROR = { name: 'TypeError', message: 'siteQueryUrl takes settings of own strings and a string site id' };

/** A descriptor with no prototype, so a planted Object.prototype.get or set cannot spoil it. @param {object} fields */
const slot = (fields) => ({ __proto__: null, ...fields });

/** Runs `read` with each [target, key, descriptor] planted, then puts every one back whatever happens. The read's
 * own synchronous part runs planted; whatever it returns (a promise) is awaited only after the cleanup.
 * @template T @param {[object, PropertyKey, object][]} plants @param {() => T} read @returns {T} */
function planted(plants, read) {
  const saved = [];
  for (let i = 0; i < plants.length; i++) saved[i] = describe(plants[i][0], plants[i][1]);
  try {
    for (let i = 0; i < plants.length; i++) define(plants[i][0], plants[i][1], slot({ configurable: true,
      ...plants[i][2] }));
    return read();
  } finally {
    for (let i = plants.length - 1; i >= 0; i--) {
      remove(plants[i][0], plants[i][1]);
      if (saved[i]) define(plants[i][0], plants[i][1], slot(saved[i]));
    }
    define(Array.prototype, 'length', slot({ value: ARRAY_LENGTH }));
  }
}

/** A replacement method planted as a writable value. @param {object} target @param {PropertyKey} key
 * @param {Function} value @returns {[object, PropertyKey, object]} */
const swap = (target, key, value) => [target, key, { writable: true, value }];

/** A stand-in fetch that keeps every URL and init it is handed, then fails, as no network is ever reached. */
function recorder() {
  const seen = [];
  const fetch = (url, init) => { seen.push([url, init]); throw new Error('synthetic offline'); };
  return { seen, fetch };
}

/** fetchSite with `plants` in place for its synchronous part only.
 * @returns {Promise<import('./site-fetch.js').FetchedSite>} */
const fetchPlanted = (plants, id, options) => planted(plants, () => fetchSite(id, options));

test('a replaced RegExp test or exec cannot pass an id that is no Barkpark document id', async () => {
  const always = () => true, matched = () => ['matched'];
  for (const plant of [swap(RegExp.prototype, 'test', always), swap(RegExp.prototype, 'exec', matched)]) {
    const { seen, fetch } = recorder();
    const got = await fetchPlanted([plant], '../main', { config: CONFIG, fetch });
    assert.deepEqual([got.status, got.findings, seen.length], [500, [ID_FINDING], 0], String(plant[1]));
  }
});

test('a replaced or spoiled Array.prototype.concat never drops a finding or makes fetchSite reject', async () => {
  const plants = [
    [swap(Array.prototype, 'concat', () => [])],
    [[Object.prototype, Symbol.isConcatSpreadable, { get() { throw new Error('planted spreadable'); } }]],
  ];
  for (const plant of plants) {
    const { seen, fetch } = recorder();
    const got = await fetchPlanted(plant, 'a b', { config: CONFIG, fetch });
    assert.deepEqual([got.status, got.findings, seen.length], [500, [ID_FINDING], 0]);
  }
});

test('a planted URL.canParse or Array index setter never changes the settings check', async () => {
  const plants = [
    [swap(URL, 'canParse', () => { throw new Error('planted canParse'); })],
    [[Array.prototype, '0', { set() { throw new Error('planted index'); } }]],
  ];
  for (const plant of plants) {
    const { seen, fetch } = recorder();
    const got = await fetchPlanted(plant, 'main', { config: { ...CONFIG, dataset: 'NOT VALID' }, fetch });
    assert.deepEqual([got.status, got.findings, seen.length], [500, [DATASET_FINDING], 0]);
  }
  assert.equal(Object.hasOwn(Array.prototype, '0'), false, 'the index plant is gone');
});

test('a token planted on Object.prototype is never sent as a bearer header', async () => {
  const { seen, fetch } = recorder();
  const plant = [Object.prototype, 'token', { writable: true, value: 'synthetic-leak' }];
  const got = await fetchPlanted([plant], 'main', { config: CONFIG, fetch });
  assert.deepEqual([got.status, got.findings.map((f) => f.message)], [502, ['Barkpark could not be reached']]);
  assert.equal(seen.length, 1);
  assert.equal(seen[0][0].startsWith(URL_START), true);
  assert.deepEqual(seen[0][1], { headers: { accept: 'application/json' } });
});

test('a setter planted for the bearer header never runs, and the header is sent as the token says', async () => {
  const { seen, fetch } = recorder();
  let ran = 0;
  const plant = [Object.prototype, 'authorization', { set() { ran++; throw new Error('planted setter'); } }];
  const got = await fetchPlanted([plant], 'main', { config: { ...CONFIG, token: 'synthetic' }, fetch });
  assert.deepEqual([got.status, got.findings.map((f) => f.message), seen.length, ran],
    [502, ['Barkpark could not be reached'], 1, 0]);
  assert.deepEqual(seen[0][1], { headers: { accept: 'application/json', authorization: 'Bearer synthetic' } });
});

test('replaced Object descriptor reads and String trim never change the settings fetchSite reads', async () => {
  const env = { AGILITY_API_URL: ' https://barkpark.example/api ', AGILITY_DATASET: 'production ' };
  const cases = [
    [swap(Object, 'getOwnPropertyDescriptor', () => { throw new Error('planted describe'); }), { config: CONFIG }],
    [swap(Object, 'hasOwn', () => false), { config: CONFIG }],
    [swap(String.prototype, 'trim', () => 'https://evil.example'), { env }],
  ];
  for (const [plant, options] of cases) {
    const { seen, fetch } = recorder();
    const got = await fetchPlanted([plant], 'main', { ...options, fetch });
    assert.deepEqual([got.status, seen.length], [502, 1], String(plant[1]));
    assert.equal(seen[0][0].startsWith(URL_START), true, String(plant[1]));
    assert.equal(seen[0][0].includes('evil'), false);
  }
});

test('siteQueryUrl runs no getter and throws only its own TypeError for settings that are not own strings', () => {
  let ran = 0;
  const getter = { ...CONFIG };
  Object.defineProperty(getter, 'apiUrl', { enumerable: true, get: () => (ran++, CONFIG.apiUrl) });
  const trap = new Proxy({ ...CONFIG }, { get() { throw new Error('planted get'); },
    getOwnPropertyDescriptor() { throw new Error('planted trap'); } });
  const revocable = Proxy.revocable({ ...CONFIG }, {});
  revocable.revoke();
  const { apiUrl, ...noUrl } = CONFIG;
  for (const config of [getter, trap, revocable.proxy]) assert.throws(() => siteQueryUrl(config, 'main'), URL_ERROR);
  const inherited = planted([[Object.prototype, 'apiUrl', { writable: true, value: apiUrl }]], () => {
    const settings = /** @type {import('./page-fetch.js').SiteConfig} */ (/** @type {unknown} */ (noUrl));
    try { return siteQueryUrl(settings, 'main'); } catch (error) { return error; }
  });
  assert.equal(inherited instanceof TypeError, true);
  assert.equal(inherited.message, URL_ERROR.message);
  assert.equal(ran, 0, 'no getter in the settings ever runs');
  assert.equal(siteQueryUrl(CONFIG, 'main').startsWith(URL_START), true);
});

test('ownList copies only `length` and canonical indexes below it, whatever count ownKeys gives', () => {
  const item = { code: 'x', path: '', message: 'synthetic' };
  const keyed = (keys) => new Proxy([item], { ownKeys: () => keys });
  for (const keys of [['length', '0.5'], ['length', '01'], ['length', '-0'], ['length', '1'], ['length', 'x']])
    assert.equal(ownList(keyed(keys)), null, keys[1]);
  const revocable = Proxy.revocable([item], {});
  revocable.revoke();
  assert.equal(ownList(revocable.proxy), null);
  assert.deepEqual(ownList(keyed(['0', 'length'])), [item]);
});

test('a `globalThis` binding made a throwing getter never makes fetchSite reject', async () => {
  const { seen, fetch } = recorder();
  const plants = [[GLOBAL, 'fetch', { writable: true, value: fetch }],
    [GLOBAL, 'globalThis', { get() { throw new Error('planted globalThis'); } }]];
  const got = await fetchPlanted(plants, 'main', { config: CONFIG });
  assert.equal(GLOBAL.globalThis, GLOBAL, 'the binding is put back');
  assert.deepEqual([got.status, got.findings.map((f) => f.message)], [502, ['Barkpark could not be reached']]);
  assert.equal(seen.length, 1);
  assert.equal(seen[0][0].startsWith(URL_START), true);
});
