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
