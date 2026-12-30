import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { validateSection } from '../model/place.js';
import { seamFindings } from './move-block-seam.js';

const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys;
const assign = Object.assign, create = Object.create;
const ProxyCtor = Proxy, revocable = Proxy.revocable;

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
