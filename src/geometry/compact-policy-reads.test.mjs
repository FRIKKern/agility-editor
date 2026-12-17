// compact-policy reads cutoffs, options, sections, frames, places, areas and block lists as own data: no getter or
// prototype member runs or supplies a value, each field is read once, and a hostile proxy reads as no data.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateSection } from '../model/place.js';
import { chooseCompactMode, compactSuggestion, initCompactFrame, resolveCompactPlaces } from './compact-policy.js';

/** @returns {any} */
function example() {
  return {
    type: 'section',
    id: 'section',
    blocks: ['right', 'left', 'loose'].map((id) => ({ type: 'text', id })),
    layout: {
      mode: 'place',
      grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: {
        wide: { cols: 24, ref: true, places: { right: { area: [1, 13, 4, 25] }, left: { area: [2, 1, 4, 13] } } },
      },
      relations: [],
    },
  };
}

const SUGGESTED = {
  left: { area: [1, 1, 3, 9] }, right: { area: [3, 1, 6, 9] }, loose: { area: [6, 1, 7, 9] },
};

/** A proxy whose every trap throws. */
const hostile = () => new Proxy({}, {
  get() { throw new Error('trap'); },
  getOwnPropertyDescriptor() { throw new Error('trap'); },
  ownKeys() { throw new Error('trap'); },
  getPrototypeOf() { throw new Error('trap'); },
  has() { throw new Error('trap'); },
});

/** Plants `value` at Array.prototype[0] while `run` runs, then restores index 0 and length.
 * @param {unknown} value @param {() => void} run */
function withArrayIndex(value, run) {
  const length = Array.prototype.length;
  try {
    Object.defineProperty(Array.prototype, 0, { value, configurable: true, writable: true, enumerable: true });
    run();
  } finally {
    delete Array.prototype[0];
    Array.prototype.length = length;
  }
  assert.equal(Array.prototype.length, 0);
  assert.equal(Object.hasOwn(Array.prototype, 0), false);
}

test('chooseCompactMode takes cutoffs only as own data and refuses a hostile proxy as a RangeError', () => {
  let calls = 0;
  const getters = {
    get suggestAbove() { calls += 1; return 50; },
    get deriveAbove() { calls += 1; return 80; },
  };
  assert.throws(() => chooseCompactMode(60, Object.create({ suggestAbove: 50, deriveAbove: 80 })), RangeError);
  assert.throws(() => chooseCompactMode(60, /** @type {any} */ (getters)), RangeError);
  assert.equal(calls, 0);
  assert.throws(() => chooseCompactMode(60, /** @type {any} */ (hostile())), RangeError);
  const bare = Object.assign(Object.create(null), { suggestAbove: 50, deriveAbove: 80 });
  assert.equal(chooseCompactMode(60, bare), 'pin-suggestion');
});

test('initCompactFrame takes no option from Object.prototype and stores compact past a planted setter', () => {
  const planted = ['mode', 'cols', 'by', 'compact'];
  let set = 0;
  try {
    Object.defineProperty(Object.prototype, 'mode', { value: 'author-only', configurable: true, writable: true });
    Object.defineProperty(Object.prototype, 'cols', { value: 3, configurable: true, writable: true });
    Object.defineProperty(Object.prototype, 'by', { value: 'planted', configurable: true, writable: true });
    Object.defineProperty(Object.prototype, 'compact', { set() { set += 1; }, configurable: true });
    const { section, mode, suggestion } = initCompactFrame(example());
    assert.equal(mode, 'pin-suggestion');
    assert.deepEqual(suggestion, SUGGESTED);
    const compact = Object.getOwnPropertyDescriptor(section.layout.frames, 'compact')?.value;
    assert.equal(compact?.cols, 8);
    assert.equal(compact?.pin?.by, 'm0-default');
    assert.equal(set, 0);
  } finally {
    for (const key of planted) delete Object.prototype[/** @type {any} */ (key)];
  }
  assert.deepEqual(planted.filter((key) => Object.hasOwn(Object.prototype, key)), []);
});

test('initCompactFrame copies a section without running a getter and refuses a hostile proxy as a RangeError', () => {
  let calls = 0;
  const section = example();
  Object.defineProperty(section, 'title', { get() { calls += 1; return 'got'; }, enumerable: true });
  const { section: started } = initCompactFrame(section);
  assert.equal(calls, 0);
  assert.equal(Object.hasOwn(started, 'title'), false);
  assert.deepEqual(validateSection(started), []);
  assert.throws(() => initCompactFrame(/** @type {any} */ (hostile())), RangeError);
});

test('compactSuggestion skips holes, Array.prototype, getters and items that are no block or place', () => {
  const section = example();
  section.blocks = [, null, { type: 'text', id: 'right' }, { type: 'text', id: 7 }, { type: 'text', id: 'left' }];
  let calls = 0;
  const wide = section.layout.frames.wide;
  Object.defineProperty(wide.places, 'stray', { get() { calls += 1; return { area: [1, 1, 9, 9] }; },
    enumerable: true });
  wide.places.bad = { area: [1, 1, Infinity, 9] };
  const area = [2, 1, 4, 13];
  Object.defineProperty(area, 2, { get() { calls += 1; return 4; }, enumerable: true });
  wide.places.left = { area };
  withArrayIndex({ id: 'ghost' }, () => {
    assert.deepEqual(compactSuggestion(section, wide, 8), {
      right: { area: [1, 1, 4, 9] }, left: { area: [4, 1, 5, 9] },
    });
  });
  assert.equal(calls, 0);
  assert.deepEqual(compactSuggestion(/** @type {any} */ (hostile()), /** @type {any} */ (hostile()), 8), {});
});

test('resolveCompactPlaces reads no section as no places and keeps appended rows on safe whole lines', () => {
  assert.deepEqual(resolveCompactPlaces(/** @type {any} */ (null)), { pinned: false, places: {} });
  assert.deepEqual(resolveCompactPlaces(/** @type {any} */ (hostile())), { pinned: false, places: {} });

  const section = example();
  section.layout.frames.compact = { places: { right: { area: [1, 1, 'x', 9] }, left: { area: [1, 1, 3, 9] } } };
  assert.deepEqual(resolveCompactPlaces(section, 4).places.loose, { area: [3, 1, 4, 5] });

  section.layout.frames.compact = { cols: 6, places: { right: { area: [1, 1, Number.MAX_SAFE_INTEGER, 7] } } };
  const { places } = resolveCompactPlaces(section);
  for (const id of Object.keys(places)) {
    for (const line of places[id].area) assert.ok(Number.isSafeInteger(line), `${id} ${line}`);
  }
  assert.equal(Object.hasOwn(places, 'left'), false);
});

test('resolveCompactPlaces appends blocks past a replaced array iterator and a planted Array.prototype index', () => {
  const section = example();
  section.blocks = [, { type: 'text', id: 'loose' }];
  section.layout.frames.compact = { cols: 6, places: { right: { area: [1, 1, 4, 7] } } };
  const iterator = Array.prototype[Symbol.iterator];
  try {
    Array.prototype[Symbol.iterator] = function* () {};
    withArrayIndex({ id: 'ghost' }, () => {
      assert.deepEqual(resolveCompactPlaces(section), {
        pinned: true, places: { right: { area: [1, 1, 4, 7] }, loose: { area: [4, 1, 5, 7] } },
      });
    });
  } finally {
    Array.prototype[Symbol.iterator] = iterator;
  }
  assert.equal(Array.prototype[Symbol.iterator], iterator);
});

test('resolveCompactPlaces reads layout and blocks once each, by descriptor, with no get', () => {
  for (const pinned of [false, true]) {
    const section = example();
    if (pinned) section.layout.frames.compact = { cols: 8, places: { left: { area: [1, 1, 2, 9] } } };
    /** @type {Record<string, number>} */ const reads = {};
    const proxy = new Proxy(section, {
      get() { throw new Error('get'); },
      getOwnPropertyDescriptor(target, key) {
        reads[String(key)] = (reads[String(key)] ?? 0) + 1;
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
    const { places } = resolveCompactPlaces(proxy);
    assert.deepEqual(places, pinned
      ? { left: { area: [1, 1, 2, 9] }, right: { area: [2, 1, 3, 9] }, loose: { area: [3, 1, 4, 9] } }
      : SUGGESTED);
    assert.deepEqual({ layout: reads.layout, blocks: reads.blocks }, { layout: 1, blocks: 1 });
  }
});
