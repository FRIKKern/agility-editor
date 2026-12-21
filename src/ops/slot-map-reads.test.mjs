// Slot mapping reads its block, doc and options as own data, once per call, on built-ins taken at load: getters,
// planted prototype keys, proxies, throwing or revoked traps, callables, lying lists and swapped built-ins change no
// result and run nothing of the caller's.
import assert from 'node:assert/strict';
import test from 'node:test';
import { OpRefused } from './place.js';
import { copy, reader } from './slot-map-read.js';
import { mapBlockSlots } from './slot-map.js';

/** @param {unknown} block @param {string} surface @param {unknown} [options] */
const map = (block, surface, options) => mapBlockSlots(block, /** @type {never} */ (surface),
  /** @type {never} */ (options));
/** The refusal `fn` throws, as plain data. @param {() => unknown} fn */
function refusal(fn) {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof OpRefused);
    return [error.code, error.findings[0].path, error.message];
  }
  return assert.fail('no refusal');
}
const SURFACES = ['web', 'mail', 'tui'];

/** A hero with every slot, two bound from the doc. */
function block() {
  return { id: 'story', type: 'hero', binding: { field: 'story.title', mode: 'text' },
    intent: { boundFieldRefs: ['story.note'] },
    slots: { badge: 'New', action: { type: 'button', label: 'Visit', href: '/visit' }, caption: 'At the bend',
      body: ['Pack ', { type: 'text', text: 'lunch' }], items: [{ id: 'first', slots: { title: 'First stop' } }],
      media: { src: '/trail.png', alt: 'Trail bend', width: 400,
        sources: [{ src: '/b.png', width: 300 }, { src: '/a.png', width: 100 }] } } };
}
const doc = () => ({ story: { title: 'A day out', note: 'n' } });
const WANT = SURFACES.map((surface) => map(block(), surface, { doc: doc(), cols: 10 }));

test('a fair block keeps its mapping', () => {
  assert.equal(WANT[0].slots.title?.text, 'A day out');
  assert.deepEqual(WANT[0].fieldRefs, ['story.note', 'story.title']);
});

test('getters on any own key, hidden or Symbol, never run and refuse as copyData did', () => {
  let ran = 0;
  const getter = (/** @type {boolean} */ enumerable) => ({ enumerable, configurable: true, get() { ran += 1; } });
  const loud = block(), hidden = block(), symbol = block(), options = { doc: doc() };
  Object.defineProperty(loud.slots, 'title', getter(true));
  Object.defineProperty(hidden.slots.media, 'poster', getter(false));
  Object.defineProperty(symbol.slots.action, Symbol('href'), getter(false));
  Object.defineProperty(options, 'cols', getter(false));
  assert.deepEqual(refusal(() => map(loud, 'web')),
    ['slot-data', 'block.slots', 'expected enumerable data properties']);
  assert.deepEqual(refusal(() => map(hidden, 'web')),
    ['slot-data', 'block.slots.media', 'expected enumerable data properties']);
  assert.deepEqual(refusal(() => map(symbol, 'web')), ['slot-data', 'block.slots.action', 'expected string keys']);
  assert.deepEqual(refusal(() => map(block(), 'web', options)),
    ['slot-data', 'options', 'expected enumerable data properties']);
  assert.equal(ran, 0);
});

test('keys planted on Object.prototype, Array.prototype and String.prototype supply nothing', () => {
  const keys = ['binding', 'slots', 'mode', 'fallback', 'label', 'href', 'alt', 'caption', 'text', 'kind', 'src',
    'poster', 'sources', 'type', 'title', 'content', 'intent', 'boundFieldRefs', 'doc', 'cols', 'rows', 'halfBlocks',
    '-1', '0', '1', '2'];
  /** @type {string[]} */ const runs = [];
  const protos = [Object.prototype, Array.prototype, String.prototype];
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  for (const proto of protos) for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    Object.defineProperty(proto, key, { configurable: true, get() { runs.push(key); return 'media'; } });
  }
  /** @type {unknown[]} */ let got;
  try {
    got = SURFACES.map((surface) => map(block(), surface, { doc: doc(), cols: 10 }));
  } finally {
    for (const proto of protos) for (let i = 0; i < keys.length; i += 1) Reflect.deleteProperty(proto, keys[i]);
    if (length) Object.defineProperty(Array.prototype, 'length', length);
  }
  assert.deepEqual(runs, []);
  assert.deepEqual(got, WANT);
});

/** Wraps every object below `value` in one proxy each that tallies its traps. */
function counted(/** @type {unknown} */ value, /** @type {Map<object, Record<string, number>>} */ tallies,
  /** @type {Map<object, object>} */ made) {
  if (value === null || typeof value !== 'object') return value;
  const target = /** @type {Record<string, unknown>} */ (value), known = made.get(target);
  if (known) return known;
  for (const key of Object.keys(target)) target[key] = counted(target[key], tallies, made);
  const tally = { ownKeys: 0, describe: 0, proto: 0, get: 0 };
  tallies.set(target, tally);
  const proxy = new Proxy(target, {
    ownKeys(t) { tally.ownKeys += 1; return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor(t, k) { tally.describe += 1; return Reflect.getOwnPropertyDescriptor(t, k); },
    getPrototypeOf(t) { tally.proto += 1; return Reflect.getPrototypeOf(t); },
    get(t, k, r) { tally.get += 1; return Reflect.get(t, k, r); },
  });
  made.set(target, proxy);
  return proxy;
}

test('each object, shared or not, is read once: one key listing, one description per key, no get', () => {
  /** @type {Map<object, Record<string, number>>} */ const tallies = new Map();
  const made = new Map(), source = block(), given = doc();
  // The doc and the block share an object, so one reader meets it twice.
  /** @type {Record<string, unknown>} */ (given).shared = source.slots.media;
  const got = map(counted(source, tallies, made), 'web', counted({ doc: given, cols: 10 }, tallies, made));
  assert.deepEqual(got, WANT[0]);
  for (const [object, tally] of tallies) {
    assert.deepEqual(tally, { ownKeys: 1, describe: Reflect.ownKeys(object).length, proto: 1, get: 0 });
  }
});

test('one reader meets the same throwing proxy twice and its trap runs once', () => {
  let calls = 0;
  const throwing = new Proxy({}, { ownKeys() { calls += 1; throw new Error('trap'); } });
  const reads = reader();
  const first = refusal(() => copy(reads, throwing, 'a')), second = refusal(() => copy(reads, throwing, 'b'));
  assert.equal(calls, 1);
  assert.deepEqual([first, second], [['slot-data', 'a', 'cannot be read as JSON data'],
    ['slot-data', 'b', 'cannot be read as JSON data']]);
  assert.deepEqual(refusal(() => map(throwing, 'web')), ['slot-data', 'block', 'cannot be read as JSON data']);
});

test('a proxy revoked after its first read reads the same at its second', () => {
  const source = block(), given = doc();
  let described = 0;
  const { proxy, revoke } = Proxy.revocable(source.slots.media, { getOwnPropertyDescriptor(t, k) {
    const entry = Reflect.getOwnPropertyDescriptor(t, k);
    described += 1;
    if (described === Reflect.ownKeys(t).length) revoke();
    return entry;
  } });
  source.slots.media = /** @type {never} */ (proxy);
  /** @type {Record<string, unknown>} */ (given).shared = proxy;
  assert.deepEqual(map(source, 'web', { doc: given, cols: 10 }), WANT[0]);
});

test('callables and callable proxies are refused before any trap fires', () => {
  let traps = 0;
  const handler = new Proxy({}, { get() { traps += 1; return undefined; } });
  const callable = new Proxy(function slot() {}, handler);
  const source = block();
  source.slots.badge = /** @type {never} */ (callable);
  assert.deepEqual(refusal(() => map(source, 'web')), ['slot-data', 'block.slots.badge', 'expected acyclic JSON data']);
  assert.deepEqual(refusal(() => map(callable, 'web')), ['slot-data', 'block', 'expected acyclic JSON data']);
  assert.deepEqual(refusal(() => map(block(), 'web', callable)),
    ['slot-data', 'options', 'expected acyclic JSON data']);
  assert.equal(traps, 0);
});

test('lying, sparse and keyed lists are refused as no dense list', () => {
  const lying = new Proxy(['Pack '], { getOwnPropertyDescriptor(t, k) {
    return k === 'length' ? { value: 2, writable: true } : Reflect.getOwnPropertyDescriptor(t, k);
  } });
  const sparse = ['Pack '];
  sparse.length = 2;
  const keyed = Object.assign(['Pack '], { extra: true });
  for (const body of [lying, sparse, keyed]) {
    const source = block();
    source.slots.body = /** @type {never} */ (body);
    assert.deepEqual(refusal(() => map(source, 'web')), ['slot-data', 'block.slots.body', 'expected a dense list']);
  }
});

test('swapped built-ins change no mapping', () => {
  /** @type {[object, PropertyKey][]} */
  const swapped = [[String.prototype, 'split'], [String.prototype, 'replace'], [String.prototype, 'codePointAt'],
    [String.prototype, 'startsWith'], [String.prototype, 'includes'], [String.prototype, Symbol.iterator],
    [Array.prototype, 'map'], [Array.prototype, 'flatMap'], [Array.prototype, 'flat'], [Array.prototype, 'filter'],
    [Array.prototype, 'some'], [Array.prototype, 'find'], [Array.prototype, 'sort'], [Array.prototype, 'join'],
    [Object, 'fromEntries'], [Number.prototype, 'toString'], [RegExp.prototype, 'test'],
    [Intl.Segmenter.prototype, 'segment'], [URL, 'canParse'], [WeakMap.prototype, 'get'], [Reflect, 'ownKeys']];
  const saved = swapped.map(([owner, key]) => Object.getOwnPropertyDescriptor(owner, key));
  /** @type {unknown[]} */ let got;
  try {
    for (const [owner, key] of swapped) {
      const value = () => { throw new Error('swapped'); };
      Object.defineProperty(owner, key, { configurable: true, writable: true, value });
    }
    got = [map(block(), 'web', { doc: doc(), cols: 10 }), map(block(), 'mail', { doc: doc(), cols: 10 })];
  } finally {
    for (let i = 0; i < swapped.length; i += 1) {
      Object.defineProperty(swapped[i][0], swapped[i][1], /** @type {PropertyDescriptor} */ (saved[i]));
    }
  }
  assert.deepEqual(got, WANT.slice(0, 2));
});
