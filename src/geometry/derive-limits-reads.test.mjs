// One reader per call (derive-read.js): each object's keys and descriptors are read once however often the call
// meets it, a failure is remembered, a function is never read, list items keep index order, and every visit, memo
// hits included, is charged to a budget the call cannot pass: past it there is no suggestion and nothing throws.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readingOrder, suggestCompact } from './derive.js';
import { MAX_VISITS } from './derive-read.js';

/** Send runtime input through the boundary even when it fails the declared types.
 * @param {unknown} s @param {unknown} f @param {unknown} [c] */
const suggest = (s, f, c) =>
  suggestCompact(/** @type {never} */ (s), /** @type {never} */ (f), /** @type {never} */ (c));
/** @param {unknown} placed */
const order = (placed) => readingOrder(/** @type {never} */ (placed));
/** @param {...unknown} ids */
const section = (...ids) => ({ blocks: ids.map((id) => ({ id })) });
/** @param {unknown} places */
const wide = (places) => ({ cols: 24, ref: true, places });
/** @param {number} row @param {number} [n] */
const stacked = (row, n = 1) => ({ area: [row, 1, row + n, 9] });

/** A proxy over `target` that counts each trap by key; `fail` names a key whose descriptor trap throws.
 * @param {object} target @param {string} [fail] */
function counted(target, fail) {
  /** @type {Map<string, number>} */ const calls = new Map();
  const tick = (/** @type {string} */ name) => calls.set(name, (calls.get(name) ?? 0) + 1);
  const proxy = new Proxy(target, {
    ownKeys(t) { tick('ownKeys'); return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor(t, k) {
      tick(`describe ${String(k)}`);
      if (k === fail) throw new Error('trap');
      return Reflect.getOwnPropertyDescriptor(t, k);
    },
    get(t, k) { tick(`get ${String(k)}`); return Reflect.get(t, k); },
  });
  return { proxy, calls };
}

test('an area shared by many places is listed and described once per call, never read through get', () => {
  const { proxy, calls } = counted([1, 1, 3, 25]);
  const places = { a: { area: proxy }, b: { area: proxy }, c: { area: proxy } };
  assert.deepEqual(suggest(section('a', 'b', 'c'), wide(places)),
    { a: stacked(1, 2), b: stacked(3, 2), c: stacked(5, 2) });
  assert.deepEqual([...calls], [['ownKeys', 1], ['describe 0', 1], ['describe 1', 1], ['describe 2', 1],
    ['describe 3', 1], ['describe length', 1]]);
  calls.clear();
  const pair = ['x', proxy];
  assert.deepEqual(order([pair, pair]), [pair, pair]);
  assert.equal(calls.get('ownKeys'), 1, 'a new call reads it again, once');
  assert.equal(calls.get('describe 2'), 1);
});

test('a descriptor that cannot be read fails its object once, and the call still answers', () => {
  const { proxy, calls } = counted([1, 1, 3, 25], '2');
  const places = { a: { area: proxy }, b: { area: proxy }, c: { area: [1, 1, 2, 25] } };
  const got = suggest(section('a', 'b', 'c'), wide(places));
  assert.deepEqual(got, { c: stacked(1), a: stacked(2), b: stacked(3) });
  assert.equal(calls.get('ownKeys'), 1);
  assert.equal(calls.get('describe 2'), 1, 'the failure is remembered, not asked again');
});

test('a function, a callable proxy included, is never read: no trap of it runs', () => {
  let runs = 0;
  const trap = () => { runs += 1; throw new Error('trap'); };
  const hostile = new Proxy(() => {}, { ownKeys: trap, getOwnPropertyDescriptor: trap, get: trap, has: trap,
    getPrototypeOf: trap, apply: trap });
  assert.deepEqual(suggest(hostile, hostile), {});
  assert.deepEqual(suggest({ blocks: hostile }, wide(hostile)), {});
  assert.deepEqual(suggest(section(hostile, 'a'), wide({ a: { area: hostile, focal: hostile } })), { a: stacked(1) });
  assert.deepEqual(order(hostile), []);
  assert.deepEqual(order([['a', hostile], hostile]), []);
  assert.equal(runs, 0);
});

test('list items keep index order whatever order ownKeys gives them', () => {
  /** @param {unknown[]} target */
  const reversed = (target) => new Proxy(target, { ownKeys: (t) => Reflect.ownKeys(t).reverse() });
  const blocks = reversed([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
  assert.deepEqual(Object.keys(suggest({ blocks }, wide({}))), ['a', 'b', 'c']);
  const area = reversed([2, 1, 4, 25]);
  assert.deepEqual(suggest(section('x', 'y'), wide({ x: { area }, y: { area: [1, 1, 2, 25] } })),
    { y: stacked(1), x: stacked(2, 2) });
  const a = ['a', [1, 1, 2, 9]], b = ['b', [1, 9, 2, 17]];
  assert.deepEqual(order(reversed([a, b])), [a, b]);
});

test('a trailing hole, a non-enumerable item or a symbol key is no line', () => {
  const trailing = [1, 1, 3];
  trailing.length = 4;
  const hidden = [1, 1, 3, 25];
  Object.defineProperty(hidden, 3, { value: 25, enumerable: false });
  const marked = Object.assign([1, 1, 3, 25], { [Symbol('x')]: 1 });
  const places = { t: { area: trailing }, h: { area: hidden }, m: { area: marked } };
  const got = suggest(section('t', 'h', 'm'), wide(places));
  assert.deepEqual(got, { m: stacked(1, 2), t: stacked(3), h: stacked(4) });
  const long = ['a', [1, 1, 2, 9]];
  long.length = 3;
  assert.deepEqual(order([long]), [], 'a pair with a hole after its area is no whole pair');
});

test('memo hits are charged: a shared area seen past the budget gives no order, and the next call is whole', () => {
  const area = [1, 1, 2, 9];
  const pairs = Array.from({ length: MAX_VISITS / 8 }, (_, i) => [`p${i}`, area]);
  const started = Date.now();
  assert.deepEqual(order(pairs), []);
  assert.ok(Date.now() - started < 5000, 'the call stops at its budget');
  const few = pairs.slice(0, 3);
  assert.deepEqual(order(few), few);
});

test('a list with more keys than the budget suggests nothing, and nothing throws', () => {
  const blocks = new Array(MAX_VISITS + 1).fill(0);
  assert.deepEqual(suggest({ blocks }, wide({})), {});
  assert.deepEqual(order(blocks), []);
  assert.deepEqual(suggest(section('a'), wide({})), { a: stacked(1) });
});

test('a long reversed order sorts in charged merges, with no Array.prototype.sort', () => {
  const n = 4000, sort = Array.prototype.sort;
  const placed = Array.from({ length: n }, (_, i) => [`p${i}`, [2 * (n - i), 1, 2 * (n - i) + 1, 9]]);
  let got;
  Array.prototype.sort = () => { throw new Error('replaced'); };
  try {
    got = order(placed);
  } finally {
    Array.prototype.sort = sort;
  }
  assert.equal(got.length, n);
  for (let i = 0; i < n; i++) assert.equal(got[i], placed[n - 1 - i]);
});

test('built-ins the page replaces after load change nothing, focal points included', () => {
  const saved = { finite: Number.isFinite, isArray: Array.isArray, ownKeys: Reflect.ownKeys, keys: Object.keys,
    describe: Reflect.getOwnPropertyDescriptor, get: WeakMap.prototype.get, set: WeakMap.prototype.set,
    max: Math.max, min: Math.min, assign: Object.assign };
  const broken = () => { throw new Error('replaced'); };
  let got;
  try {
    Number.isFinite = () => false;
    Array.isArray = /** @type {typeof Array.isArray} */ (/** @type {unknown} */ (() => false));
    Reflect.ownKeys = broken;
    Reflect.getOwnPropertyDescriptor = broken;
    Object.keys = broken;
    Object.assign = broken;
    WeakMap.prototype.get = broken;
    WeakMap.prototype.set = broken;
    Math.max = broken;
    Math.min = broken;
    got = [suggest(section('img', 'b'), wide({ img: { area: [1, 1, 3, 25], focal: [-0.5, 1.5] } })),
      order([['a', [1, 1, 2, 9]]])];
  } finally {
    Number.isFinite = saved.finite;
    Array.isArray = saved.isArray;
    Reflect.ownKeys = saved.ownKeys;
    Reflect.getOwnPropertyDescriptor = saved.describe;
    Object.keys = saved.keys;
    Object.assign = saved.assign;
    WeakMap.prototype.get = saved.get;
    WeakMap.prototype.set = saved.set;
    Math.max = saved.max;
    Math.min = saved.min;
  }
  assert.deepEqual(got, [{ img: { ...stacked(1, 2), focal: [0, 1] }, b: stacked(3) }, [['a', [1, 1, 2, 9]]]]);
});

test('a merge never reads past its entries: a getter at index 2 of a prototype never runs', () => {
  let runs = 0;
  const length = Array.prototype.length;
  const trap = { get() { runs += 1; throw new Error('trap'); }, configurable: true };
  const a = ['a', [1, 1, 2, 9]], b = ['b', [3, 1, 4, 9]];
  let got;
  Object.defineProperty(Array.prototype, 2, trap);
  Object.defineProperty(Object.prototype, 2, trap);
  try {
    got = [order([b, a]), suggest(section('b', 'a'), wide({ b: { area: [3, 1, 4, 25] }, a: { area: [1, 1, 2, 25] } }))];
  } finally {
    delete Array.prototype[2];
    delete (/** @type {Record<number, unknown>} */ (Object.prototype))[2];
    Array.prototype.length = length;
  }
  assert.deepEqual(got, [[a, b], { a: stacked(1), b: stacked(2) }]);
  assert.equal(runs, 0);
});

test('a list whose keys cannot be read still pays its length step, revoked or throwing', () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  const shut = new Proxy([], { ownKeys() { throw new Error('trap'); } });
  const pair = ['a', [1, 1, 2, 9]];
  /** @param {number} i */
  const failing = (i) => {
    if (i % 2) return new Proxy([], { ownKeys() { throw new Error('trap'); } });
    const gone = Proxy.revocable([], {});
    gone.revoke();
    return gone.proxy;
  };
  const many = Array.from({ length: 1 << 18 }, (_, i) => failing(i));
  assert.deepEqual(order([...many, pair]), [], 'each fresh failing list is charged its length');
  assert.deepEqual(order([proxy, shut, pair]), [pair]);
});

test('each item readingOrder gives back is charged: one more repeated pair than fits gives none', () => {
  const pair = ['a', [1, 1, 2, 9]];
  const fits = 21845; // 2 + (n + 1) + n + 21 + 15 (n - 1) + 2 n ceil(log2 n) + n steps, the last n for the output
  assert.equal(order(Array(fits).fill(pair)).length, fits);
  assert.deepEqual(order(Array(fits + 1).fill(pair)), []);
});
