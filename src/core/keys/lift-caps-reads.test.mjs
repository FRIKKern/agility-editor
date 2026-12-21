// The key lift's read caps and list order: a short area never reaches Array.prototype, every own key is charged
// before it is described (so the cap wins over a trap that throws later), every list item read is charged, a shared
// object deep in derived boxes is reused only where it still fits under the depth cap, and a list whose own keys are
// listed out of order keeps each item at its own index. Global changes are put back in `finally`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyArea, placeOpFor } from './lift.js';
import { MAX_DEPTH, MAX_VISITS, TOO_DEEP, TOO_MANY } from './lift-read.js';

/** @type {Function} */ const opFor = placeOpFor;
/** @type {Function} */ const areaOf = keyArea;

const fresh = () => ({
  type: 'section', id: 's1', blocks: [{ type: 'heading', id: 'h1' }],
  layout: { frames: { wide: { cols: 24, ref: true, places: { h1: { area: [2, 2, 5, 16] } } } } },
});
const H1 = { frame: 'wide', id: 'h1' }, COMPACT = { frame: 'compact', id: 'h1' };
const RIGHT = { key: 'ArrowRight' }, DOWN = { key: 'ArrowDown' }, place = { area: [1, 1, 3, 9] };
const tooMany = { name: 'RangeError', message: TOO_MANY }, tooDeep = { name: 'RangeError', message: TOO_DEEP };
/** A proxy over `list` whose own keys come last index first. @param {unknown[]} list */
const reversed = (list) => new Proxy(list, {
  ownKeys: (t) => [...Reflect.ownKeys(t).filter((k) => k !== 'length').reverse(), 'length'],
});

test('a short area takes nothing from a throwing Array.prototype[3]', () => {
  const was = Object.getOwnPropertyDescriptor(Array.prototype, 3);
  Object.defineProperty(Array.prototype, 3, { configurable: true, get() { throw new Error('index 3'); } });
  try {
    assert.equal(areaOf([2, 2, 5], 'ArrowRight', false, 24), null);
    const short = fresh();
    short.layout.frames.wide.places.h1.area = [2, 2, 5];
    assert.equal(opFor(short, H1, RIGHT), null);
  } finally {
    if (was) Object.defineProperty(Array.prototype, 3, was);
    else delete Array.prototype[3];
    Object.defineProperty(Array.prototype, 'length', { value: 0 });
  }
});

test('each own key is charged before it is described: the cap wins over a later trap', () => {
  const keys = [];
  for (let i = 0; i <= MAX_VISITS; i++) keys.push(Symbol(i));
  keys.push('frame');
  const target = new Proxy({ frame: 'wide' }, {
    ownKeys: () => keys,
    getOwnPropertyDescriptor() { throw new Error('describe'); },
  });
  assert.throws(() => opFor(fresh(), target, RIGHT), tooMany);
});

test('each item a list read gives is charged', () => {
  const dense = [];
  for (let i = 0; i < 40000; i++) dense.push(i + 1);
  assert.throws(() => areaOf(dense, 'ArrowRight', false, 24), tooMany);
});

test('a shared object met shallow and then deep is refused past the depth cap', () => {
  /** @type {Record<string, unknown>} */ let shared = { end: true };
  for (let i = 0; i < MAX_DEPTH - 24; i++) shared = { next: shared };
  /** @type {Record<string, unknown>} */ let deep = { shared };
  for (let i = 0; i < 100; i++) deep = { next: deep };
  assert.ok(opFor(fresh(), COMPACT, DOWN, () => ({ h1: place, shallow: shared })).derived.shallow);
  assert.throws(() => opFor(fresh(), COMPACT, DOWN, () => ({ h1: place, shallow: shared, deep })), tooDeep);
});

test('a list whose own keys come out of order keeps each item at its index', () => {
  assert.deepEqual(areaOf(reversed([2, 2, 5, 16]), 'ArrowRight', false, 24), [2, 3, 5, 17]);
  const op = opFor(fresh(), COMPACT, DOWN, () => ({ h1: { area: reversed([1, 1, 3, 9]) },
    order: reversed(['a', 'b', 'c', 'd']) }));
  assert.deepEqual(op.area, [2, 1, 4, 9]);
  assert.deepEqual(op.derived.order, ['a', 'b', 'c', 'd']);
  assert.deepEqual(op.derived.h1.area, [1, 1, 3, 9]);
});

test('Array.prototype is left as it was', () => {
  assert.equal(Array.prototype.length, 0);
  assert.equal(Object.getOwnPropertyDescriptor(Array.prototype, 3), undefined);
});
