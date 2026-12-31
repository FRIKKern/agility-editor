import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { width, wrap } from './tui-cells.js';

// Taken before any test plants anything, so putting things back never goes through what a test planted.
const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, remove = Reflect.deleteProperty;
const apply = Reflect.apply, ownKeys = Reflect.ownKeys, prototypeOf = Object.getPrototypeOf;

const TEXT = 'a well-formed label 東京　大阪 see 👩🏽‍💻 co­operate';
const ROWS = wrap(TEXT, 9), CELLS = width(TEXT);

const SEGMENTS = prototypeOf(new Intl.Segmenter('und', { granularity: 'grapheme' }).segment(''));
const SEGMENT_ITERATOR = prototypeOf(SEGMENTS[Symbol.iterator].call(new Intl.Segmenter().segment('')));
const GENERATOR = prototypeOf(function* () {}).prototype;

/**
 * Runs `body` with each [object, key, descriptor] planted, then puts back every descriptor taken before planting.
 * @param {[any, PropertyKey, any][]} plants @param {() => void} body
 */
function planted(plants, body) {
  /** @type {(PropertyDescriptor | undefined)[]} */ const before = [];
  for (let i = 0; i < plants.length; i += 1) before[i] = describe(plants[i][0], plants[i][1]);
  const length = describe(Array.prototype, 'length');
  try {
    for (let i = 0; i < plants.length; i += 1) define(plants[i][0], plants[i][1], plants[i][2]);
    body();
  } finally {
    for (let i = plants.length - 1; i >= 0; i -= 1) {
      const saved = before[i];
      if (saved) define(plants[i][0], plants[i][1], saved);
      else remove(plants[i][0], plants[i][1]);
    }
    define(Array.prototype, 'length', /** @type {PropertyDescriptor} */ (length));
  }
}

test('a page that replaces built-ins after load changes no width and no row', () => {
  let ran = 0;
  /** @param {any} target @param {PropertyKey} key @returns {[any, PropertyKey, any]} */
  const spy = (target, key) => {
    const original = describe(target, key)?.value;
    /** @this {unknown} @param {any[]} args */
    function value(...args) { ran += 1; return apply(original, this, args); }
    return [target, key, { __proto__: null, value, writable: true, configurable: true }];
  };
  /** @type {unknown} */ let rows, cells, empty, wide;
  planted([spy(RegExp.prototype, 'exec'), spy(RegExp.prototype, 'test'), spy(String.prototype, Symbol.iterator),
    spy(String.prototype, 'codePointAt'), spy(String.prototype, 'slice'), spy(Intl.Segmenter.prototype, 'segment'),
    spy(SEGMENTS, Symbol.iterator), spy(SEGMENT_ITERATOR, 'next'), spy(GENERATOR, 'next'),
    spy(Array.prototype, 'push'), spy(Object, 'defineProperty'), spy(Object, 'getPrototypeOf'),
    spy(Reflect, 'apply')], () => {
    rows = wrap(TEXT, 9);
    cells = width(TEXT);
    empty = wrap('', 4);
    wide = width('東京');
  });
  equal(ran, 0);
  deepEqual([rows, cells, empty, wide], [ROWS, CELLS, [''], 4]);
});

test('Array.prototype index setters and Object.prototype descriptor keys see no glyph and no row', () => {
  let ran = 0;
  const trap = { __proto__: null, get() { ran += 1; return 'planted'; }, set() { ran += 1; }, configurable: true };
  /** @type {[any, PropertyKey, any][]} */ const plants = [];
  for (let i = 0; i < 40; i += 1) plants.push([Array.prototype, String(i), trap]);
  /** @type {unknown[]} */ let rows = [];
  /** @type {unknown} */ let cells;
  const key = () => ({ __proto__: null, value() { ran += 1; }, writable: true, configurable: true });
  planted([...plants, [Object.prototype, 'get', key()], [Object.prototype, 'set', key()]], () => {
    rows = wrap(TEXT, 9);
    cells = width(TEXT);
  });
  equal(ran, 0);
  equal(cells, CELLS);
  deepEqual(rows, ROWS);
  for (let i = 0; i < rows.length; i += 1) equal(typeof describe(rows, i)?.value, 'string');
});

/** An object that counts every conversion and every proxy trap. */
function hostile() {
  const counter = { ran: 0 };
  const bump = () => { counter.ran += 1; return 4; };
  const base = { toString: bump, valueOf: bump, [Symbol.toPrimitive]: bump };
  /** @type {ProxyHandler<object>} */ const handler = {};
  for (const name of ['get', 'has', 'ownKeys', 'getOwnPropertyDescriptor', 'getPrototypeOf', 'apply']) {
    /** @type {any} */ (handler)[name] = () => { counter.ran += 1; throw new Error('trap'); };
  }
  return { counter, value: base, proxy: new Proxy(base, handler) };
}

test('text that is not a string and columns that are not a number run no conversion and no trap', () => {
  const { counter, value, proxy } = hostile();
  equal(width(value), 0);
  equal(width(proxy), 0);
  equal(width(12), 0);
  deepEqual(wrap(value, 9), ['']);
  deepEqual(wrap(proxy, 9), ['']);
  deepEqual(wrap('one two three', value), ['one two three']);
  deepEqual(wrap('one two three', proxy), ['one two three']);
  deepEqual(wrap('one two three', '4'), ['one two three']);
  equal(counter.ran, 0);
});

test('a missing column count still sets no limit, and strings wrap as before', () => {
  deepEqual(wrap('one two three', undefined), ['one two three']);
  deepEqual(wrap('one two three four', 8), ['one two', 'three', 'four']);
  deepEqual(wrap('2026-12-10', 5), ['2026-', '12-10']);
  equal(width('café'), 4);
  equal(width('\ud800x'), 2);
  equal(ownKeys(wrap('a b', 1)).length, 3);
});
