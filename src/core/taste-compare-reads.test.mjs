// A taste comparison reads its captures as own data, once per call, on built-ins taken at load: getters, planted
// prototype keys, proxies, throwing traps, shuffled key orders, cycles and swapped built-ins change no verdict.
import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateTasteComparison } from './taste-compare.js';

/** @typedef {Parameters<typeof evaluateTasteComparison>[0]} Captures */
/** @param {unknown} web @param {unknown} projections */
const compare = (web, projections) => evaluateTasteComparison(/** @type {Captures} */ (web),
  /** @type {Captures} */ (projections));

const box = (/** @type {number} */ y) => ({ x: 10, y, w: 80, h: 20, content_w: 70, content_h: 18 });
/** Two blocks stacked in a 100 by 100 capture, the first bound to a field. */
function capture() {
  return { width: 100, height: 100, bindings: [{ field: 'page.title', value: { text: 'Hi', tags: ['a', 'b'] } }],
    blocks: [{ id: 'one', box: box(10), emphasis: 0.8, bindings: [{ field: 'one.text', value: 'One' }] },
      { id: 'two', box: box(40), emphasis: 0.2 }],
    flourishes: [{ id: 'spark', form: 'rule', box: { x: 0, y: 90, w: 10, h: 5 }, background: true }] };
}
const all = () => ({ sheet: capture(), wide: capture(), compact: capture() });
const WANT = compare(all(), all());

test('a fair capture keeps its verdict', () => {
  assert.equal(WANT.decision, 'use-stage-2');
  for (const pair of WANT.comparisons) assert.deepEqual(pair.issues, []);
});

test('getters on captures, blocks and bindings never run', () => {
  let ran = 0;
  const web = all(), target = all();
  const getter = (/** @type {unknown} */ value) => ({ enumerable: true, configurable: true,
    get() { ran += 1; return value; } });
  Object.defineProperty(target, 'wide', getter(capture()));
  Object.defineProperty(web.sheet.blocks[0], 'box', getter(box(10)));
  Object.defineProperty(target.compact.bindings[0], 'value', getter({ text: 'Hi', tags: ['a', 'b'] }));
  const result = compare(web, target);
  assert.equal(ran, 0);
  assert.equal(result.decision, 'rollback-to-stage-1');
  assert.deepEqual(result.comparisons[0].issues.map(({ code }) => code), ['invalid-content-box']);
  assert.deepEqual(result.comparisons[2].issues.map(({ code }) => code), ['changed-binding']);
});

test('keys planted on Object.prototype and Array.prototype supply nothing', () => {
  const keys = ['legible', 'unitAspect', 'flourishes', 'native', 'sheet', 'bindings', '5'];
  /** @type {unknown[]} */ const runs = [];
  // Saved before index 5 is planted: planting it grows Array.prototype.length, and deleting it does not shrink it.
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  for (const proto of [Object.prototype, Array.prototype]) {
    for (const key of keys) {
      Object.defineProperty(proto, key, { configurable: true, get() { runs.push(key); return false; } });
    }
  }
  /** @type {unknown} */ let got;
  try {
    const web = all(), target = all();
    target.wide.blocks.length = 1;
    got = [compare(all(), all()), compare(web, target).comparisons[1].whitespaceRhythm];
  } finally {
    for (const proto of [Object.prototype, Array.prototype]) for (const key of keys) Reflect.deleteProperty(proto, key);
    if (length) Object.defineProperty(Array.prototype, 'length', length);
  }
  assert.deepEqual(runs, []);
  assert.equal(Array.prototype.length, 0);
  const wide = compare(all(), { ...all(), wide: { ...capture(), blocks: [capture().blocks[0]] } });
  assert.deepEqual(got, [WANT, wide.comparisons[1].whitespaceRhythm]);
});

/** A proxy over `target` that counts each trap by object, and fails the test on any `get`. */
function counted(/** @type {object} */ target, /** @type {Map<object, Record<string, number>>} */ counts) {
  const tally = { ownKeys: 0, describe: 0, get: 0 };
  counts.set(target, tally);
  return new Proxy(target, {
    ownKeys(t) { tally.ownKeys += 1; return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor(t, k) { tally.describe += 1; return Reflect.getOwnPropertyDescriptor(t, k); },
    get(t, k, r) { tally.get += 1; return Reflect.get(t, k, r); },
  });
}

test('each object, shared or not, has its keys listed once per call and no get', () => {
  /** @type {Map<object, Record<string, number>>} */ const counts = new Map();
  const shared = capture();
  const block = counted(shared.blocks[0], counts);
  const one = counted({ ...shared, blocks: [block, shared.blocks[1]] }, counts);
  const web = counted({ sheet: one, wide: one, compact: one }, counts);
  for (let call = 0; call < 2; call++) {
    for (const tally of counts.values()) tally.ownKeys = tally.describe = tally.get = 0;
    assert.deepEqual(compare(web, web), WANT);
    for (const tally of counts.values()) {
      assert.equal(tally.ownKeys, 1);
      assert.equal(tally.get, 0);
    }
    assert.equal(counts.get(shared.blocks[0])?.describe, Object.keys(shared.blocks[0]).length);
  }
});

test('a throwing or revoked proxy reads as no object and throws nothing', () => {
  const thrower = new Proxy({}, { ownKeys() { throw new Error('trap'); } });
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const web = all();
  /** @type {unknown[]} */ (web.sheet.blocks)[1] = thrower;
  const result = compare({ ...web, wide: proxy }, all());
  assert.equal(result.decision, 'rollback-to-stage-1');
  assert.deepEqual(result.comparisons[0].issues.map(({ code }) => code), ['invalid-block-id', 'added-block']);
  assert.equal(result.comparisons[1].issues[0].code, 'incomplete-snapshot');
});

test('a list whose keys come back reversed keeps its items in place', () => {
  const web = all();
  web.sheet.blocks = new Proxy(web.sheet.blocks, { ownKeys: (t) => Reflect.ownKeys(t).reverse() });
  assert.deepEqual(compare(web, all()), WANT);
});

test('a cycle in a bound value is cut, never followed', () => {
  const web = all(), target = all();
  /** @type {Record<string, unknown>} */ const a = { text: 'Hi' }, b = { text: 'Hi' };
  a.self = a;
  b.self = b;
  web.sheet.bindings[0].value = /** @type {never} */ (a);
  target.sheet.bindings[0].value = /** @type {never} */ (b);
  assert.deepEqual(compare(web, target).comparisons[0].issues, []);
});

test('built-ins swapped after load change no verdict', () => {
  const P = Array.prototype;
  const swapped = /** @type {[object, PropertyKey][]} */ ([[P, 'map'], [P, 'filter'], [P, 'some'], [P, 'every'],
    [P, 'includes'], [P, Symbol.iterator], [P, 'push'], [P, 'sort'], [Map.prototype, 'get'], [Map.prototype, 'has'],
    [Set.prototype, 'has'], [Number, 'isFinite'], [Array, 'isArray'], [String.prototype, 'trim'], [Object, 'keys'],
    [Object, 'hasOwn'], [Math, 'max']]);
  const saved = swapped.map(([o, k]) => /** @type {[object, PropertyKey, PropertyDescriptor | undefined]} */ (
    [o, k, Object.getOwnPropertyDescriptor(o, k)]));
  /** @type {unknown} */ let got;
  try {
    // Indexed loops: a swapped Array iterator would stop the test's own for...of.
    for (let i = 0; i < saved.length; i++) {
      Object.defineProperty(saved[i][0], saved[i][1], { configurable: true, writable: true, value: () => true });
    }
    got = compare(all(), all());
  } finally {
    for (let i = 0; i < saved.length; i++) {
      const d = saved[i][2];
      if (d) Object.defineProperty(saved[i][0], saved[i][1], d);
    }
  }
  assert.deepEqual(got, WANT);
});
