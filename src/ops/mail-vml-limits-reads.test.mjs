// The VML options reader's limits: every visit and every key is charged to a per-call budget, depth is checked
// before a value is looked at, a list is checked whole before any item is described, and a failure is remembered.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as typed from './mail-vml.js';

// The API under hostile input: every argument is whatever a caller may pass.
/** @type {(options?: unknown) => string} */
const buildMsoButton = /** @type {never} */ (typed.buildMsoButton);
/** @type {(text: unknown, options?: unknown) => string} */
const wrapMsoContainer = /** @type {never} */ (typed.wrapMsoContainer);
import { MAX_DEPTH, MAX_VISITS, MISSING, option, vmlReader } from './mail-vml-read.js';

const button = { href: 'https://example.test/start', label: 'Get started' };
/** @param {unknown} error */
const unreadable = (error) => error instanceof TypeError &&
  /** @type {{ code?: unknown }} */ (/** @type {unknown} */ (error)).code === 'vml-unreadable';
/** A list `depth` levels deep, `leaf` innermost. @param {number} depth @param {unknown} leaf */
function nested(depth, leaf) {
  let value = leaf;
  for (let i = 0; i < depth; i++) value = [value];
  return value;
}

test('a failed object stays failed: the same reader refuses it again without a second read', () => {
  let reads = 0;
  const bad = new Proxy({}, { ownKeys() { reads++; throw new Error('trap'); } });
  const reader = vmlReader();
  assert.throws(() => reader.copy(bad), (error) => error === reader.stop);
  assert.throws(() => reader.copy(bad), (error) => error === reader.stop);
  assert.throws(() => reader.copy({ again: bad }), (error) => error === reader.stop);
  assert.equal(reads, 1);
  assert.throws(() => buildMsoButton({ ...button, a: bad, b: [bad, bad] }), unreadable);
  assert.equal(reads, 2);
});

test('a copy has no prototype at any level, keeps own undefined apart from missing and hidden keys hidden', () => {
  const source = { a: undefined, b: { c: [1, { d: 'x' }] } };
  Object.defineProperty(source, 'quiet', { value: 2, enumerable: false });
  const copy = /** @type {{ a: unknown, b: { c: [number, object] } }} */ (vmlReader().copy(source));
  assert.equal(Object.getPrototypeOf(copy), null);
  assert.equal(Object.getPrototypeOf(copy.b), null);
  assert.ok(Array.isArray(copy.b.c));
  assert.equal(Object.getPrototypeOf(copy.b.c[1]), null);
  assert.ok(Object.hasOwn(copy, 'a'));
  assert.equal(Object.getOwnPropertyDescriptor(copy, 'quiet')?.enumerable, false);
  assert.notEqual(copy.b, source.b);
  assert.equal(option(/** @type {Record<string, unknown>} */ (copy), 'a', 7), 7);
  assert.equal(option(/** @type {Record<string, unknown>} */ (copy), 'none', 8), 8);
  assert.ok(MISSING !== undefined && Object.isFrozen(MISSING));
});

test('a list whose keys are not exactly its indexes and length is refused before any item is described', () => {
  /** @param {string[]} keys @param {number} length */
  const lying = (keys, length) => {
    const asked = [];
    const proxy = new Proxy([], {
      ownKeys: () => [...keys, 'length'],
      getOwnPropertyDescriptor(target, key) {
        asked.push(key);
        return key === 'length' ? { value: length, writable: true, enumerable: false, configurable: false }
          : { value: 'item', writable: true, enumerable: true, configurable: true };
      },
    });
    return { proxy, asked };
  };
  /** @type {[string[], number][]} */
  const cases = [[['0'], 2], [['0', '1', '2'], 2], [['0', 'x'], 2], [['0', '01'], 2], [['5'], 1]];
  for (const [keys, length] of cases) {
    const { proxy, asked } = lying(keys, length);
    assert.throws(() => vmlReader().copy(proxy));
    assert.ok(asked.every((key) => key === 'length'), `${keys}: ${asked}`);
  }
  assert.throws(() => buildMsoButton({ ...button, extra: lying(['0'], 2).proxy }), unreadable);
  assert.throws(() => vmlReader().copy([, 'hole']));
  const named = /** @type {string[] & { extra?: number }} */ (['a']);
  named.extra = 1;
  assert.throws(() => vmlReader().copy(named));
  assert.deepEqual(vmlReader().copy(['a', 'b']), ['a', 'b']);
});

test('a list length that is no whole count is refused before any item is described', () => {
  for (const length of [1.5, -1, 2 ** 32, '1']) {
    const asked = [];
    const proxy = new Proxy([], {
      ownKeys: () => ['0', 'length'],
      getOwnPropertyDescriptor(target, key) {
        asked.push(key);
        return key === 'length' ? { value: length, writable: true, enumerable: false, configurable: false }
          : { value: 'item', writable: true, enumerable: true, configurable: true };
      },
    });
    assert.throws(() => vmlReader().copy(proxy));
    assert.ok(asked.every((key) => key === 'length'), `${length}: ${asked}`);
  }
});

test('depth is checked before a primitive is returned', () => {
  const reader = () => vmlReader();
  assert.deepEqual(reader().copy(nested(MAX_DEPTH, 'leaf')), nested(MAX_DEPTH, 'leaf'));
  assert.throws(() => reader().copy(nested(MAX_DEPTH + 1, 'leaf')));
  assert.throws(() => reader().copy(nested(MAX_DEPTH + 1, undefined)));
  assert.throws(() => reader().copy(nested(MAX_DEPTH + 1, null)));
  // Option values start one level down, under the options record.
  assert.ok(wrapMsoContainer('Body', { extra: nested(MAX_DEPTH - 1, 1) }));
  assert.throws(() => wrapMsoContainer('Body', { extra: nested(MAX_DEPTH, 1) }), unreadable);
});

test('a reused copy carries its height, so a deep object met again lower down is refused', () => {
  const deep = nested(MAX_DEPTH - 10, 'leaf');
  assert.ok(vmlReader().copy([deep, nested(9, deep)]));
  assert.throws(() => vmlReader().copy([deep, nested(10, deep)]));
  assert.throws(() => vmlReader().copy([nested(10, deep), deep]));
  const empty = {}, list = [];
  assert.ok(vmlReader().copy([empty, list, nested(MAX_DEPTH - 1, empty), nested(MAX_DEPTH - 1, list)]));
});

test('a cycle is refused, never a stack overflow', () => {
  const loop = /** @type {Record<string, unknown>} */ ({ a: 1 });
  loop.self = loop;
  assert.throws(() => wrapMsoContainer('Body', { extra: loop }), unreadable);
  const options = /** @type {Record<string, unknown>} */ ({ ...button });
  options.again = options;
  assert.throws(() => buildMsoButton(options), unreadable);
});

test('every visit is charged: primitives, undefined and nullish items push a call past its budget', () => {
  const size = (MAX_VISITS >> 1) + 1000;
  for (const item of [0, undefined]) {
    assert.throws(() => wrapMsoContainer('Body', { extra: new Array(size).fill(item) }), unreadable);
  }
  // Under half the budget's keys and visits, the same list reads.
  assert.ok(wrapMsoContainer('Body', { extra: new Array((MAX_VISITS >> 1) - 1000).fill(0) }));
});

test('memo hits are charged: one shared object, met again and again, pushes the call past its budget', () => {
  const shared = { a: 1 };
  const size = (MAX_VISITS >> 1) + 1000;
  // Fresh work is the list's keys and the shared object's one key: about half the budget. The rest is memo hits.
  const list = new Array(size).fill(shared);
  assert.ok(size + 1 + 2 < MAX_VISITS * 0.6);
  assert.throws(() => wrapMsoContainer('Body', { extra: list }), unreadable);
  const reader = vmlReader();
  assert.throws(() => reader.copy(list), (error) => error === reader.stop);
});

test('the budget is per call: a large read in one call leaves the next call its whole budget', () => {
  const list = new Array((MAX_VISITS >> 1) - 1000).fill(0);
  for (let i = 0; i < 2; i++) assert.ok(buildMsoButton({ ...button, extra: list }));
  const reader = vmlReader();
  reader.copy(list);
  assert.throws(() => reader.copy(list.slice()), (error) => error === reader.stop);
  assert.ok(vmlReader().copy(list.slice()));
});
