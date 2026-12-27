// site-render.js reads a site, its options and its callees' answers as own data, each field once, with every
// built-in taken at load: a getter, a key only Object.prototype holds, a proxy that throws or is revoked, or a
// replaced built-in neither shows a draft page, hides a published one, marks a page noindex nor fetches a stored page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadSitePath, previewsDrafts, sitePaths } from './site-render.js';
import { joined, MOST_ITEMS, picked } from './site-render-read.js';

/** @param {string} id */
const section = (id) => ({ type: 'section', id, blocks: [{ type: 'paragraph', id: `${id}-text`, text: `${id} words` }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: { wide: { cols: 4, ref: true, places: { [`${id}-text`]: { area: [1, 1, 2, 5] } } } } } });
const site = () => ({ type: 'site', id: 'site', baseUrl: 'https://example.test',
  globalSections: { header: section('top'), footer: section('bottom') },
  pages: [{ id: 'home', path: '/', title: 'Home', sections: [section('home')] },
    { id: 'soon', path: '/soon', title: 'Soon', draft: true, sections: [section('soon')] },
    { id: 'later', path: '/later', title: 'Later' }],
  redirects: [{ from: '/old', to: '/', status: 301 }] });
const config = () => ({ apiUrl: 'https://barkpark.example', dataset: 'site', apiVersion: '2025-02-19',
  perspective: 'published' });
const trap = () => { throw new Error('trap'); };
/** @param {object} target */
const hostile = (target) => new Proxy(target, { get: trap, has: trap, ownKeys: trap,
  getOwnPropertyDescriptor: trap, getPrototypeOf: trap });
/** @param {object} target */
const revoked = (target) => {
  const pair = Proxy.revocable(target, {});
  pair.revoke();
  return pair.proxy;
};
/** Runs `run` with `key` defined on `owner` as `entry`, and puts the old one back whatever happens.
 * @param {object} owner @param {PropertyKey} key @param {PropertyDescriptor} entry
 * @param {() => Promise<void> | void} run */
async function planted(owner, key, entry, run) {
  const old = Object.getOwnPropertyDescriptor(owner, key);
  Object.defineProperty(owner, key, { configurable: true, ...entry });
  try {
    await run();
  } finally {
    if (old) Object.defineProperty(owner, key, old);
    else Reflect.deleteProperty(owner, key);
  }
}
/** @param {object} owner @param {PropertyKey} key @param {unknown} value @param {() => Promise<void> | void} run */
const polluted = (owner, key, value, run) => planted(owner, key, { value, writable: true }, run);
const ALL = ['/', '/soon', '/later', '/old'];
const PUBLISHED = ['/', '/later', '/old'];

test('sitePaths reads drafts once as own data, and a hostile, revoked or null options reads as unset', async () => {
  assert.deepEqual(sitePaths(site()), PUBLISHED);
  /** @type {Record<string, number>} */ const reads = {};
  const counted = new Proxy({ drafts: true }, { get: trap, has: trap, ownKeys: trap, getPrototypeOf: trap,
    getOwnPropertyDescriptor: (target, key) => {
      reads[String(key)] = (reads[String(key)] ?? 0) + 1;
      return Reflect.getOwnPropertyDescriptor(target, key);
    } });
  assert.deepEqual(sitePaths(site(), counted), ALL);
  assert.deepEqual(reads, { drafts: 1 });
  let ran = 0;
  const getter = Object.defineProperty({}, 'drafts', { enumerable: true, get: () => { ran++; return true; } });
  assert.deepEqual(sitePaths(site(), getter), PUBLISHED);
  assert.equal(ran, 0);
  for (const options of [hostile({ drafts: true }), revoked({ drafts: true }), null, 7]) {
    assert.deepEqual(sitePaths(site(), /** @type {never} */ (options)), PUBLISHED);
  }
  await polluted(Object.prototype, 'drafts', true, () => {
    assert.deepEqual(sitePaths(site()), PUBLISHED);
    assert.deepEqual(sitePaths(site(), {}), PUBLISHED);
  });
});

test('sitePaths takes no page draft from Object.prototype, and runs no Array.prototype setter', async () => {
  await polluted(Object.prototype, 'draft', true, () => {
    assert.deepEqual(sitePaths(site()), PUBLISHED);
  });
  let set = 0;
  /** @type {unknown} */ let paths;
  // Planted and taken off in one synchronous turn, so only sitePaths runs while the setters are there.
  const entry = { configurable: true, get: () => undefined, set: () => { set++; } };
  Object.defineProperty(Array.prototype, 0, entry);
  Object.defineProperty(Array.prototype, 3, entry);
  try {
    paths = sitePaths(site(), { drafts: true });
  } finally {
    Reflect.deleteProperty(Array.prototype, 0);
    Reflect.deleteProperty(Array.prototype, 3);
  }
  assert.deepEqual(paths, ALL);
  assert.equal(set, 0, 'no setter ran');
});

test('loadSitePath takes no noindex from Object.prototype', async () => {
  const plain = await loadSitePath(site(), '/');
  assert.equal(plain.noindex, false);
  await polluted(Object.prototype, 'noindex', true, async () => {
    const drawn = await loadSitePath(site(), '/');
    assert.equal(drawn.status, 200);
    assert.equal(drawn.noindex, false);
    assert.equal(Object.hasOwn(drawn.headers, 'x-robots-tag'), false);
  });
});

test('a Barkpark that fails stays a refusal when Object.prototype holds a body', async () => {
  const fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
  const plain = JSON.stringify(await loadSitePath(site(), '/later', { config: config(), fetch }));
  assert.equal(JSON.parse(plain).kind, 'refused');
  const body = { draft: false, rev: 'r', updatedAt: null, sections: [], fields: [] };
  await polluted(Object.prototype, 'body', body, async () => {
    assert.equal(JSON.stringify(await loadSitePath(site(), '/later', { config: config(), fetch })), plain);
  });
});

test('loadSitePath reads each option once from the options themselves', async () => {
  /** @type {Record<string, number>} */ const reads = {};
  const options = new Proxy({ drafts: true }, { get: trap, has: trap, ownKeys: trap, getPrototypeOf: trap,
    getOwnPropertyDescriptor: (target, key) => {
      reads[String(key)] = (reads[String(key)] ?? 0) + 1;
      return Reflect.getOwnPropertyDescriptor(target, key);
    } });
  assert.equal((await loadSitePath(site(), '/soon', options)).status, 200);
  assert.deepEqual(reads, { config: 1, fetch: 1, drafts: 1, frame: 1, mount: 1, headings: 1 });
});

test('previewsDrafts answers with the built-ins of module load', async () => {
  const swaps = /** @type {[object, PropertyKey, unknown][]} */ ([[Array.prototype, 'includes', () => true],
    [Object, 'getOwnPropertyDescriptor', () => ({ value: 'drafts' })], [Object, 'hasOwn', () => false],
    [Reflect, 'apply', trap], [globalThis, 'Boolean', () => true], [globalThis, 'Number', () => 0],
    [globalThis, 'String', () => 'drafts'], [globalThis, 'Set', trap]]);
  for (const [owner, key, value] of swaps) {
    await polluted(owner, key, value, () => {
      assert.equal(previewsDrafts({ perspective: 'bogus' }), false, String(key));
      assert.equal(previewsDrafts({ perspective: 'published' }), false, String(key));
      assert.equal(previewsDrafts({ perspective: 'drafts' }), true, String(key));
    });
  }
});

test('a page with stored sections is never fetched, even when Object.hasOwn is replaced', async () => {
  let asked = 0;
  const fetch = async () => { asked++; return { ok: true, status: 200, json: async () => ({ result: null }) }; };
  const live = globalThis.fetch;
  globalThis.fetch = /** @type {never} */ (fetch);
  try {
    await polluted(Object, 'hasOwn', () => false, async () => {
      await loadSitePath(site(), '/', { config: config(), fetch });
    });
  } finally {
    globalThis.fetch = live;
  }
  assert.equal(asked, 0);
});

test('loadSitePath never throws a raw TypeError for a revoked site or options', async () => {
  for (const [given, options] of /** @type {[unknown, unknown][]} */ ([[revoked(site()), undefined],
    [site(), revoked({})], [hostile(site()), hostile({})]])) {
    const drawn = await loadSitePath(given, '/', /** @type {never} */ (options));
    assert.equal(typeof drawn.status, 'number');
  }
});

test('a noindex page defines its X-Robots-Tag, so no Object.prototype setter runs', async () => {
  let set = 0;
  await planted(Object.prototype, 'x-robots-tag', { get: () => undefined, set: () => { set++; } }, async () => {
    const drawn = await loadSitePath(site(), '/soon', { drafts: true });
    assert.equal(drawn.status, 200);
    assert.equal(Object.getOwnPropertyDescriptor(drawn.headers, 'x-robots-tag')?.value, 'noindex');
  });
  assert.equal(set, 0, 'no setter ran');
});

test('a list longer than MOST_ITEMS reads as empty, so a fake length walks no index', () => {
  let reads = 0;
  const fake = new Proxy({ length: 0xffffffff }, { getOwnPropertyDescriptor: (target, key) => {
    reads++;
    return Reflect.getOwnPropertyDescriptor(target, key);
  } });
  assert.deepEqual(picked(fake, (item) => item), []);
  assert.deepEqual(joined([fake, { length: MOST_ITEMS + 1 }, ['a']]), ['a']);
  assert.equal(reads, 2, 'only length was read');
  assert.deepEqual(picked({ length: 2, 0: 'a', 1: 'b' }, (item) => item), ['a', 'b']);
});
