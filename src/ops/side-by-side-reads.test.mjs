import assert from 'node:assert/strict';
import test from 'node:test';
import { columnWidths as widthsOf, sideBySide as bandsOf } from './side-by-side.js';

/** Send runtime input through the boundary even when it fails the declared types. @param {unknown} items */
const sideBySide = (items) => bandsOf(/** @type {any} */ (items));
/** @param {unknown} spans @param {unknown} total @param {unknown} gutter @param {unknown} least */
const columnWidths = (spans, total, gutter, least) => widthsOf(/** @type {any} */ (spans),
  /** @type {any} */ (total), /** @type {any} */ (gutter), /** @type {any} */ (least));

/** @param {string} id @param {unknown} area */
const at = (id, area) => ({ id, area });
const left = () => at('a', [1, 1, 3, 12]);
const right = () => at('b', [1, 13, 3, 25]);
const pair = [{ columns: [['a'], ['b']], spans: [11, 12] }];

/** Runs `run` with `key` set on `proto`, and takes it off again whatever happens. Array.prototype is a list, so an
 * index planted on it grows its length: that is put back too.
 * @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => void} run */
function polluted(proto, key, value, run) {
  const length = Array.prototype.length;
  const had = Object.getOwnPropertyDescriptor(proto, key);
  // Descriptors with no prototype, so a planted Object.prototype.get or set cannot spoil them.
  const data = (/** @type {object} */ fields) => Object.assign(Object.create(null), fields);
  Object.defineProperty(proto, key, data({ value, configurable: true, writable: true, enumerable: false }));
  try {
    run();
  } finally {
    delete proto[/** @type {keyof object} */ (key)];
    if (had) Object.defineProperty(proto, key, data(had));
    Array.prototype.length = length;
    assert.equal(Array.prototype.length, 0);
  }
}

/** @param {object} target @param {unknown} [value] */
const throwing = (target, value = new Error('trap')) => new Proxy(target, {
  get() { throw value; }, ownKeys() { throw value; }, getOwnPropertyDescriptor() { throw value; },
  getPrototypeOf() { throw value; }, has() { throw value; },
});
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
};

test('an item takes its id and area as its own data, never from Object.prototype', () => {
  polluted(Object.prototype, 'area', [1, 1, 3, 12], () => {
    assert.deepEqual(sideBySide([left(), { id: 'free' }, right()]), [], 'an unplaced block still ends the band');
  });
  polluted(Object.prototype, 'id', 'ghost', () => {
    assert.deepEqual(sideBySide([left(), { area: [1, 13, 3, 25] }]), [], 'a block with no id is not placed');
  });
  assert.deepEqual(sideBySide([left(), at(/** @type {any} */ (7), [1, 13, 3, 25])]), [], 'an id is a string');
});

test('a hole is no item and an area with a hole is no area, whatever Array.prototype holds', () => {
  assert.deepEqual(sideBySide([left(), , right()]), [], 'a hole ends the band');
  polluted(Array.prototype, 1, at('mid', [1, 1, 3, 12]), () => {
    assert.deepEqual(sideBySide([left(), , right()]), []);
  });
  polluted(Array.prototype, 1, 13, () => {
    assert.deepEqual(sideBySide([left(), at('b', [1, , 3, 25])]), []);
  });
  const sparse = [left(), right()];
  sparse.length = 2 ** 32 - 1;
  assert.deepEqual(sideBySide(sparse), pair, 'trailing holes are read past, not walked');
});

test('a getter is never run: an item or line behind one is not there', () => {
  let runs = 0;
  const lazy = { id: 'b', get area() { runs += 1; return [1, 13, 3, 25]; } };
  const area = [1, 13, 3, 25];
  Object.defineProperty(area, 0, { get() { runs += 1; return 1; }, enumerable: true });
  const items = [left()];
  Object.defineProperty(items, 1, { get() { runs += 1; return right(); }, enumerable: true });
  assert.deepEqual(sideBySide([left(), lazy]), []);
  assert.deepEqual(sideBySide([left(), at('b', area)]), []);
  assert.deepEqual(sideBySide(items), []);
  assert.equal(runs, 0);
});

test('a list length is read once, and a length that is no list length reads as no list', () => {
  for (const length of [2 ** 32, -1, 1.5, Number.NaN, '2', 'throw']) {
    let reads = 0;
    /** @param {PropertyKey} key */
    const len = (key) => {
      if (key !== 'length') return false;
      reads += 1;
      if (length === 'throw') throw new Error('length');
      return true;
    };
    const items = new Proxy([left(), right()], {
      get: (target, key, receiver) => (len(key) ? length : Reflect.get(target, key, receiver)),
      getOwnPropertyDescriptor: (target, key) => (len(key)
        ? { value: length, writable: true, enumerable: false, configurable: false }
        : Reflect.getOwnPropertyDescriptor(target, key)),
    });
    assert.deepEqual(sideBySide(items), [], `length ${String(length)}`);
    assert.ok(reads <= 1, `length ${String(length)} read ${reads} times`);
  }
});

test('a hostile proxy is refused as data and never throws', () => {
  for (const items of [throwing([]), revoked(), throwing({}), [throwing({}), right()], [left(), at('b', revoked())],
    [left(), at('b', throwing([1, 13, 3, 25]))], null, 'ab', { length: 2, 0: left(), 1: right() }]) {
    assert.deepEqual(sideBySide(items), []);
  }
});

test('a page replacing Array.prototype members changes no band', () => {
  const iterator = Array.prototype[Symbol.iterator];
  const constructor = Array.prototype.constructor;
  try {
    Array.prototype[Symbol.iterator] = function* empty() {};
    // @ts-ignore a page may plant any constructor
    Array.prototype.constructor = { [Symbol.species]: function frozen() { return Object.freeze([]); } };
    assert.deepEqual(JSON.parse(JSON.stringify(sideBySide([left(), right()]))), pair);
    assert.deepEqual(JSON.parse(JSON.stringify(columnWidths([10, 8], 552, 24, 120))), [293, 235]);
  } finally {
    Array.prototype[Symbol.iterator] = iterator;
    Array.prototype.constructor = constructor;
  }
  polluted(Object.prototype, 'get', () => 1, () => polluted(Object.prototype, 'set', () => {}, () => {
    assert.deepEqual(sideBySide([left(), right()]), pair);
    assert.deepEqual(columnWidths([10, 8], 552, 24, 120), [293, 235]);
  }));
  polluted(Array.prototype, 0, 'planted', () => {
    const [band] = sideBySide([left(), right()]);
    assert.equal(Object.hasOwn(band.columns, 0) && Object.hasOwn(band.spans, 1), true);
  });
});

test('widths take own, positive spans and finite sizes, and never come out negative or infinite', () => {
  polluted(Array.prototype, 1, 8, () => {
    assert.equal(columnWidths([10, , 8], 552, 24, 120), undefined, 'a hole is no span');
  });
  assert.equal(columnWidths([10, , 8], 552, 0, 0), undefined);
  const refused = [[], [-5, 10], [0, 5], [Number.NaN, 5], ['10', 8], [Infinity, 1],
    [Number.MAX_VALUE, Number.MAX_VALUE], throwing([10, 8]), revoked(), { length: 2, 0: 10, 1: 8 }, null];
  for (let i = 0; i < refused.length; i += 1) {
    assert.equal(columnWidths(refused[i], 552, 24, 1), undefined, `spans case ${i}`);
  }
  for (const [total, gutter, least] of [[Number.NaN, 24, 1], [552, -24, 1], ['552', 24, 1], [552, 24, Number.NaN],
    [Infinity, 0, 0]]) {
    assert.equal(columnWidths([10, 8], total, gutter, least), undefined, `${total}, ${gutter}, ${least}`);
  }
  assert.equal(columnWidths([1, 1], 10, 20, -100), undefined, 'gutters wider than the room leave no column');
  assert.deepEqual(columnWidths([1, 1], 100, 0, -100), [50, 50]);
  assert.deepEqual(columnWidths([3], 552, 24, 120), [552], 'one column takes the room');
  assert.equal(columnWidths([Number.MAX_VALUE], 552, 0, 1), undefined, 'room times a huge span overflows');
  assert.equal(columnWidths([Number.MAX_VALUE, Number.MAX_VALUE], 552, 0, 1), undefined, 'the spans sum past finite');
  assert.equal(columnWidths([1, Number.MAX_VALUE], 552, 0, 0), undefined, 'no column is Infinity wide');
});
