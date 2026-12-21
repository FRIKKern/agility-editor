import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { validateSection } from '../model/place.js';
import { seamFindings, unreadable } from './move-block-seam.js';

const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys;
const remove = Reflect.deleteProperty, assign = Object.assign, create = Object.create;
const ProxyCtor = Proxy, revocable = Proxy.revocable;
const OBJECT_KEYS = ownKeys(Object.prototype), ARRAY_KEYS = ownKeys(Array.prototype);

const IDS = () => ({ a: true, b: true });
const layout = () => ({
  mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
  frames: {
    wide: { cols: 12, ref: true, pin: { by: 'host', reason: 'kept' }, places: { a: { area: [1, 1, 2, 3] } } },
    compact: { cols: 8, places: { b: { area: [2, 2, 3, 4], z: 1, focal: [0.3, 0.4] } } },
  },
  relations: [{ rel: 'lead', block: 'a' }, { rel: 'align', blocks: ['a', 'b'], edge: 'left' }],
});
const section = (/** @type {object} */ more = {}) => ({ type: 'section', id: 's1', layout: layout(), ...more });
/** A section validateSection reads too: it has the blocks the ids name. */
const whole = () => section({ blocks: [{ id: 'a', type: 'heading' }, { id: 'b', type: 'divider' }] });
const codes = (/** @type {{ code: string }[]} */ findings) => findings.map((f) => f.code);

/** Runs `body` with `fields` (descriptors) on `target`, then puts back what they replaced, a list's length last.
 * @param {object} target @param {Record<PropertyKey, PropertyDescriptor>} fields @param {() => void} body */
function planted(target, fields, body) {
  const names = [...ownKeys(fields), ...(Array.isArray(target) ? ['length'] : [])];
  const before = names.map((name) => describe(target, name));
  try {
    for (const name of ownKeys(fields)) {
      define(target, name, assign(create(null), { configurable: true, ...fields[name] }));
    }
    body();
  } finally {
    for (let i = 0; i < names.length; i += 1) {
      if (before[i]) define(target, names[i], assign(create(null), before[i]));
      else remove(target, names[i]);
    }
  }
}

/** @typedef {{ keys: number, described: Map<PropertyKey, number>, other: string[] }} Log */
/** Wraps every object under `value` in a counting proxy, one proxy per object, so shared objects stay shared.
 * @param {unknown} value @param {Map<object, Log>} logs @param {Map<object, object>} [made] @returns {unknown} */
function watched(value, logs, made = new Map()) {
  if (value === null || typeof value !== 'object') return value;
  if (made.has(value)) return made.get(value);
  /** @type {Log} */ const log = { keys: 0, described: new Map(), other: [] };
  const proxy = new ProxyCtor(value, {
    ownKeys: (t) => (log.keys += 1, ownKeys(t)),
    getOwnPropertyDescriptor: (t, k) => (log.described.set(k, (log.described.get(k) ?? 0) + 1), describe(t, k)),
    get: (t, k) => (log.other.push(`get ${String(k)}`), Reflect.get(t, k)),
    has: (t, k) => (log.other.push(`has ${String(k)}`), Reflect.has(t, k)),
  });
  made.set(value, proxy);
  logs.set(proxy, log);
  for (const key of ownKeys(value)) {
    const entry = describe(value, key);
    if (entry && 'value' in entry) entry.value = watched(entry.value, logs, made);
    if (entry) define(value, key, entry);
  }
  return proxy;
}

/** Each object was listed once (at most once when the call stops early), each key described at most once, and no
 * get or has trap ran. @param {Map<object, Log>} logs @param {boolean} [all] */
function readOnce(logs, all = true) {
  for (const log of logs.values()) {
    if (all) equal(log.keys, 1, 'one key list per object');
    else ok(log.keys <= 1, 'at most one key list per object');
    for (const [key, count] of log.described) equal(count, 1, `${String(key)} described once`);
    deepEqual(log.other, []);
  }
}

test('every object, the section and the ids too, is described once per call, a list\'s length included', () => {
  /** @type {Map<object, Log>} */ const logs = new Map();
  const shared = watched({ section: section(), ids: IDS() }, logs);
  logs.delete(shared);
  const { section: s, ids } = /** @type {{ section: unknown, ids: unknown }} */ (shared);
  deepEqual(seamFindings(s, ids), []);
  ok(logs.size > 10);
  readOnce(logs);
});

test('one proxy passed as the section and as the ids is read once', () => {
  /** @type {Map<object, Log>} */ const logs = new Map();
  const both = watched(section({ a: true, b: true }), logs);
  deepEqual(seamFindings(both, both), []);
  readOnce(logs);
});

test('a shared object is read once, and a chain of shared objects is read in steps, never by paths', () => {
  /** @param {boolean} back @returns {object} */
  const chain = (back) => {
    const s = section();
    /** @type {Record<string, unknown>} */ let node = back ? { loop: s.layout.frames } : { end: true };
    for (let i = 0; i < 18; i += 1) node = { a: node, b: node };
    /** @type {Record<string, unknown>} */ (s.layout.frames.wide).extra = node;
    s.layout.frames.compact.places.b.area = s.layout.frames.wide.places.a.area;
    return s;
  };
  for (const back of [false, true]) {
    /** @type {Map<object, Log>} */ const logs = new Map();
    const s = watched(chain(back), logs);
    const findings = seamFindings(s, IDS());
    ok(Array.isArray(findings), `findings with back=${back}`);
    if (!back) deepEqual(findings, []);
    readOnce(logs, !back);
  }
});

test('a cycle is left out as validateSection leaves it out, and a copy with a cut is never reused elsewhere', () => {
  const s = whole(), wide = /** @type {Record<string, unknown>} */ (s.layout.frames.wide);
  const box = { places: s.layout.frames.wide.places };
  wide.loop = s.layout.frames;
  wide.box = box;
  /** @type {Record<string, unknown>} */ (s.layout.frames.compact).box = box;
  deepEqual(seamFindings(s, IDS()), validateSection(s));
  // `blocks` is met first under `via`, where its cut lands on itself; under `second` that cut is `second`.
  /** @type {Record<string, unknown>} */ const second = { rel: 'align', edge: 'left' };
  const blocks = [second, 'a'];
  second.blocks = blocks;
  const cyclic = whole();
  /** @type {Record<string, unknown>} */ (cyclic.layout).relations = [{ rel: 'lead', block: 'a', via: blocks }, second];
  const expected = validateSection(cyclic);
  deepEqual(codes(expected), ['relation-block']);
  deepEqual(seamFindings(cyclic, IDS()), expected);
});

test('nesting past the depth a call can copy is the one unreadable finding, never a stack overflow', () => {
  const s = section();
  /** @type {Record<string, unknown>} */ let deep = {};
  for (let i = 0; i < 200000; i += 1) deep = { deep };
  /** @type {Record<string, unknown>} */ (s.layout.frames.wide).deep = deep;
  deepEqual(seamFindings(s, IDS()), unreadable());
});

test('a list is one only when its own keys are exactly its length and every index below it', () => {
  /** @type {[string, (area: number[]) => unknown][]} */
  const cases = [
    ['symbol key', (area) => define(area, Symbol('x'), { value: 1, enumerable: true })],
    ['extra key', (area) => define(area, 'extra', { value: 1, enumerable: true })],
    ['key with no descriptor', (area) => new ProxyCtor(area, { ownKeys: (t) => [...ownKeys(t), 'ghost'] })],
    ['index past length', (area) => new ProxyCtor(area, { ownKeys: (t) => ['4', ...ownKeys(t)],
      getOwnPropertyDescriptor: (t, k) => (k === '4' ? { value: 9, enumerable: true, writable: true,
        configurable: true } : describe(t, k)) })],
    ['accessor index', (area) => (define(area, '3', { get: () => 3, enumerable: true, configurable: true }), area)],
    ['hidden index', (area) => (define(area, '3', { value: 3, enumerable: false }), area)],
  ];
  for (const [name, change] of cases) {
    const s = section();
    s.layout.frames.wide.places.a = { area: /** @type {number[]} */ (change([1, 1, 2, 3])) };
    deepEqual(codes(seamFindings(s, IDS())), ['area'], name);
  }
  const s = section();
  /** @type {Record<string, unknown>} */ (s.layout.frames.wide.places.a).length = 4;
  deepEqual(seamFindings(s, IDS()), [], 'length is an ordinary key on a record');
});

test('the ids and the section are own data: a planted key or getter on Object.prototype answers for neither', () => {
  let ran = 0;
  planted(Object.prototype, {
    variant: { get: () => (ran += 1, 'odd') }, layout: { get: () => (ran += 1, layout()) },
    zz: { get: () => (ran += 1, true) },
  }, () => {
    const s = section();
    s.layout.relations = [{ rel: 'lead', block: 'toString' }, { rel: 'lead', block: 'zz' }];
    deepEqual(codes(seamFindings(s, IDS())), ['relation-block', 'relation-block']);
    const bare = /** @type {Record<string, unknown>} */ (section());
    delete bare.layout;
    deepEqual(codes(seamFindings(bare, IDS())), ['layout']);
  });
  equal(ran, 0);
});

test('a getter or index planted on Array.prototype never runs or supplies an item', () => {
  let ran = 0;
  planted(Array.prototype, { 3: { get: () => (ran += 1, 9) }, 1: { get: () => (ran += 1, 'b') } }, () => {
    const s = section();
    s.layout.frames.wide.places.a.area = [1, 1, 2];
    const holey = [{ rel: 'lead', block: 'a' }];
    holey[2] = { rel: 'lead', block: 'b' };
    s.layout.relations = holey;
    deepEqual(codes(seamFindings(s, IDS())), ['area', 'relations']);
  });
  equal(ran, 0);
});

test('a revoked or throwing proxy anywhere is the one unreadable finding, never a raw throw', () => {
  const revoked = () => {
    const { proxy, revoke } = revocable({}, {});
    revoke();
    return proxy;
  };
  const thrower = (/** @type {string} */ trap) => new ProxyCtor({ a: 1 }, { [trap]: () => {
    throw new TypeError(trap);
  } });
  const cases = [
    () => [revoked(), IDS()], () => [section(), revoked()], () => [section({ layout: revoked() }), IDS()],
    () => [section({ layout: { ...layout(), frames: thrower('ownKeys') } }), IDS()],
    () => [section({ layout: { ...layout(), relations: [thrower('getOwnPropertyDescriptor')] } }), IDS()],
    () => [thrower('getOwnPropertyDescriptor'), IDS()], () => [null, IDS()], () => [section(), 'ids'],
  ];
  for (let i = 0; i < cases.length; i += 1) {
    const [s, ids] = cases[i]();
    deepEqual(seamFindings(s, ids), unreadable(), `case ${i}`);
  }
});

test('the tests leave no planted key on Object.prototype or Array.prototype', () => {
  deepEqual(ownKeys(Object.prototype), OBJECT_KEYS);
  deepEqual(ownKeys(Array.prototype), ARRAY_KEYS);
  equal(Array.prototype.length, 0);
});
