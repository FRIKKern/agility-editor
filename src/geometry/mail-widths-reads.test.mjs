import assert from 'node:assert/strict';
import { test } from 'node:test';
import { solveMailWidths } from './mail-widths.js';

const OriginalTypeError = TypeError, OriginalRangeError = RangeError;
const twoColumns = () => [{ id: 'intro', slots: [{ type: 'cta', widthPx: 30, heightPx: 30 }] }, { id: 'detail' }];
const layout = () => ({ columns: twoColumns(), paddingPx: { leftPx: 8, rightPx: 12 }, gutterPx: 16 });

/** A data field with no prototype, so a planted Object.prototype.get cannot make it an accessor. */
const field = (value) => ({ __proto__: null, value, writable: true, configurable: true });

/** The error `run` throws, or undefined. */
function thrown(run) {
  try {
    run();
  } catch (error) {
    return error;
  }
}

/** Runs `run` with each [owner, key, value] planted as data, and always puts every original back. */
function planted(plants, run) {
  const before = plants.map(([owner, key]) => Object.getOwnPropertyDescriptor(owner, key));
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  try {
    for (const [owner, key, value, descriptor] of plants) {
      Object.defineProperty(owner, key, descriptor ?? field(value));
    }
    return run();
  } finally {
    for (let i = plants.length - 1; i >= 0; i--) {
      const [owner, key] = plants[i];
      if (before[i]) Object.defineProperty(owner, key, before[i]);
      else delete owner[key];
    }
    Object.defineProperty(Array.prototype, 'length', length);
  }
}

test('built-ins and error classes replaced after load change no width, finding or refusal', () => {
  const expected = solveMailWidths(layout());
  class Planted extends Error {}
  const cases = [
    [Math, 'min', () => 0], [Math, 'max', () => 0], [Math, 'floor', () => 1],
    [Object, 'freeze', (value) => value], [Object, 'hasOwn', () => true], [Object, 'getPrototypeOf', () => null],
    [Object, 'getOwnPropertyDescriptor', () => undefined], [Reflect, 'ownKeys', () => []],
    [Array, 'from', () => []], [Array, 'isArray', () => false],
    [Array.prototype, 'map', () => []], [Array.prototype, 'forEach', () => {}],
    [Array.prototype, 'reduce', () => 0], [Array.prototype, 'every', () => false],
    [Array.prototype, 'push', () => 0], [Set.prototype, 'has', () => true], [Set.prototype, 'add', () => {}],
    [String.prototype, 'trim', () => ''], [Number, 'isSafeInteger', () => false],
  ];
  for (const [owner, key, value] of cases) {
    const result = planted([[owner, key, value]], () => thrown(() => solveMailWidths(layout())) ?? solveMailWidths(
      layout()));
    assert.deepEqual(result, expected, String(key));
  }
  const bad = { columns: [{ id: 'intro' }, { id: 'intro' }] };
  const plants = [[globalThis, 'TypeError', Planted], [globalThis, 'RangeError', Planted]];
  const [type, range] = planted(plants, () => [thrown(() => solveMailWidths(bad)),
    thrown(() => solveMailWidths({ columns: twoColumns(), gutterPx: -1 }))]);
  assert.ok(type instanceof OriginalTypeError && !(type instanceof Planted) && /unique/.test(type.message));
  assert.ok(range instanceof OriginalRangeError && !(range instanceof Planted) && /gutterPx/.test(range.message));
  assert.equal(globalThis.TypeError, OriginalTypeError);
});

test('a non-enumerable own key is no field, and a non-enumerable index is a hole', () => {
  const expected = solveMailWidths({ columns: twoColumns() });
  const hidden = Object.defineProperty({ columns: twoColumns() }, 'gutterPx', field(40));
  assert.deepEqual(solveMailWidths(hidden), expected);
  const slot = Object.defineProperty({ type: 'cta', widthPx: 30 }, 'heightPx', field(30));
  assert.throws(() => solveMailWidths({ columns: [{ id: 'intro', slots: [slot] }] }), /heightPx/);
  const index = Object.defineProperty([{ id: 'intro' }, { id: 'detail' }], 1, { enumerable: false });
  assert.throws(() => solveMailWidths({ columns: index }), /dense array/);
});

test('a list holds at most 65535 entries, checked before any entry is read', () => {
  const slot = {}, column = (slots) => ({ columns: [{ id: 'intro', slots }] });
  assert.equal(solveMailWidths(column(new Array(65535).fill(slot))).ok, true);
  let reads = 0;
  const many = new Proxy(new Array(65536).fill(slot), {
    getOwnPropertyDescriptor(t, key) {
      if (key !== 'length') reads++;
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  assert.throws(() => solveMailWidths(column(many)), { name: 'RangeError', message: /between 0 and 65535 entries/ });
  assert.equal(reads, 0);
});

test('a slot list shared by every column cannot expand past a million reads', () => {
  const slots = new Array(1000).fill({});
  const columns = Array.from({ length: 600 }, (_, at) => ({ id: `c${at}`, slots }));
  const error = thrown(() => solveMailWidths({ columns }));
  assert.ok(error instanceof OriginalRangeError);
  assert.match(error.message, /at most 1000000 values/);
  const keys = ['columns', ...Array.from({ length: 1000001 }, (_, at) => `k${at}`)];
  const wide = new Proxy({ columns: twoColumns() }, {
    ownKeys: () => keys,
    getOwnPropertyDescriptor: (t, key) => Reflect.getOwnPropertyDescriptor(t, key)
      ?? { value: 0, writable: true, enumerable: true, configurable: true },
  });
  assert.throws(() => solveMailWidths(wide), { name: 'RangeError', message: /at most 1000000 values/ });
});
