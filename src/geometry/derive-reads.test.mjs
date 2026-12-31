// Sections, frames, places, areas and focal points are read as own data: no prototype supplies a key, an accessor or
// a get trap supplies nothing, a hostile proxy reads as no data, no page-replaceable prototype member runs, and every
// derived line is a safe integer.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readingOrder, suggestCompact } from './derive.js';

/** @param {...unknown} ids @returns {any} */
const section = (...ids) => ({ blocks: ids.map((id) => ({ id })) });
/** @param {unknown} places @returns {any} */
const wide = (places) => ({ cols: 24, ref: true, places });
/** @param {number} row @param {number} [n] */
const stacked = (row, n = 1) => ({ area: [row, 1, row + n, 9] });

/** Runs `run` with `key` set on `proto` and takes it off again whatever happens. An index planted on Array.prototype
 * grows its length, so that is put back too. Returns what `run` returned, to assert once the prototype is clean.
 * @template T @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => T} run
 * @returns {T} */
function polluted(proto, key, value, run) {
  const length = Array.prototype.length;
  const had = Object.getOwnPropertyDescriptor(proto, key);
  const data = (/** @type {object} */ fields) => Object.assign(Object.create(null), fields);
  Object.defineProperty(proto, key, data({ value, configurable: true, writable: true, enumerable: false }));
  try {
    return run();
  } finally {
    delete proto[/** @type {keyof object} */ (key)];
    if (had) Object.defineProperty(proto, key, data(had));
    Array.prototype.length = length;
    assert.equal(Array.prototype.length, 0);
  }
}

/** @param {object} target */
const throwing = (target) => new Proxy(target, {
  get() { throw new Error('trap'); }, ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
  getOwnPropertyDescriptor() { throw new Error('trap'); }, getPrototypeOf() { throw new Error('trap'); },
});
/** @returns {any} */
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
};

test('an id named after an Object.prototype member is a block like any other', () => {
  const got = suggestCompact(section('toString', 'constructor'), wide({}));
  assert.deepEqual(got, { toString: stacked(1), constructor: stacked(2) });
});

test('a block called __proto__ is an own key of the suggestion, never its prototype', () => {
  const places = JSON.parse('{"__proto__": {"area": [1, 1, 3, 25]}}');
  const got = suggestCompact(section('__proto__', 'tail'), wide(places));
  assert.equal(Object.getPrototypeOf(got), Object.prototype);
  assert.deepEqual(Object.keys(got), ['__proto__', 'tail']);
  assert.deepEqual(Object.getOwnPropertyDescriptor(got, '__proto__')?.value, stacked(1, 2));
});

test('Object.prototype supplies no places, blocks, area or focal point', () => {
  const got = [
    polluted(Object.prototype, 'places', { x: { area: [1, 1, 5, 25] } }, () =>
      suggestCompact(section('x'), /** @type {any} */ ({}))),
    polluted(Object.prototype, 'blocks', [{ id: 'ghost' }], () => suggestCompact({}, wide({}))),
    polluted(Object.prototype, 'area', [1, 1, 6, 25], () => suggestCompact(section('loose'), wide({ loose: {} }))),
    polluted(Object.prototype, 'focal', [0.2, 0.8], () =>
      suggestCompact(section('img'), wide({ img: { area: [1, 1, 3, 25] } }))),
  ];
  assert.deepEqual(got, [{ x: stacked(1) }, {}, { loose: stacked(1) }, { img: stacked(1, 2) }]);
});

test('a hole in an area or a focal point is no line, whatever Array.prototype holds', () => {
  const holed = wide({ a: { area: [1, , 3, 25] }, img: { area: [3, 1, 5, 25], focal: [0.3, ,] } });
  const got = polluted(Array.prototype, 1, 0.9, () => suggestCompact(section('a', 'img'), holed));
  assert.deepEqual(got, { img: stacked(1, 2), a: stacked(3) });
});

test('an accessor runs never and is no data', () => {
  let runs = 0;
  const places = { get x() { runs += 1; return { area: [1, 1, 4, 25] }; },
    y: { get area() { runs += 1; return [1, 1, 4, 25]; } } };
  const blocks = [{ get id() { runs += 1; return 'z'; } }, { id: 'x' }, { id: 'y' }];
  const page = { get blocks() { runs += 1; return blocks; } };
  assert.deepEqual(suggestCompact(page, wide(places)), { y: stacked(1) });
  assert.deepEqual(suggestCompact({ blocks }, wide(places)), { x: stacked(1), y: stacked(2) });
  assert.equal(runs, 0);
});

test('a get trap never supplies an area line, a focal coordinate or a list length', () => {
  const area = new Proxy([1, 1, 2, 25], { get: (t, k) => (k === '2' ? 9 : Reflect.get(t, k)) });
  const focal = new Proxy([0.1, 0.2], { get: (t, k) => (k === '0' ? 0.9 : Reflect.get(t, k)) });
  const blocks = new Proxy([{ id: 'a' }], { get: (t, k) => (k === 'length' ? 0 : Reflect.get(t, k)) });
  assert.deepEqual(suggestCompact({ blocks }, wide({ a: { area, focal } })),
    { a: { area: [1, 1, 2, 9], focal: [0.1, 0.2] } });
});

test('a hostile or revoked proxy reads as no data, and nothing throws', () => {
  const ok = { area: [1, 1, 3, 25] };
  assert.deepEqual(suggestCompact(throwing({}), throwing({})), {});
  assert.deepEqual(suggestCompact({ blocks: revoked() }, revoked()), {});
  assert.deepEqual(suggestCompact(section('a', 'b'), wide({ a: throwing({}), b: { area: throwing([]) } })),
    { a: stacked(1), b: stacked(2) });
  assert.deepEqual(suggestCompact(section('img'), wide({ img: { area: [1, 1, 3, 25], focal: throwing([]) } })),
    { img: stacked(1, 2) });
  assert.deepEqual(suggestCompact(section(throwing({}), 'a'), wide({ a: ok })), { a: stacked(1, 2) });
  const b = ['b', [1, 1, 2, 9]];
  const order = readingOrder(/** @type {any} */ ([['a', throwing([])], b, revoked()]));
  assert.equal(order.length, 1);
  assert.equal(order[0], b, 'an item kept is the one given');
});

test('an area that is not four whole-number lines follows in block order, one row high', () => {
  for (const bad of [[1, 1, Infinity, 25], [1, 1, 2.5, 25], [NaN, 1, 4, 25], [1, 1, 4], [1, 1, 4, 25, 0],
    ['1', 1, 4, 25], [1, -Infinity, 4, 25], [2 ** 53, 1, 2 ** 53 + 4, 25]]) {
    const got = suggestCompact(section('a', 'b'), wide({ a: { area: bad }, b: { area: [3, 1, 5, 25] } }));
    assert.deepEqual(got, { b: stacked(1, 2), a: stacked(3) }, String(bad));
  }
});

test('every derived line is a safe integer and no two areas overlap, however tall the wide areas are', () => {
  const tall = { area: [1, 1, 2 ** 52 + 1, 25] };
  const got = suggestCompact(section('a', 'b', 'c'), wide({ a: tall, b: { area: [1, 1, 2 ** 52 + 1, 25] }, c: tall }));
  const lines = Object.values(got).map((p) => p.area);
  for (const [r0, c0, r1, c1] of lines) {
    assert.ok([r0, c0, r1, c1].every(Number.isSafeInteger), `${r0}..${r1}`);
    assert.ok(r1 > r0 && c0 === 1 && c1 === 9);
  }
  for (let k = 1; k < lines.length; k++) assert.equal(lines[k][0], lines[k - 1][2]);
  assert.equal(lines[0][2], 2 ** 52 + 1, 'the first height fits, so it is kept');
});

test('cols that is no whole number from 1 is 8', () => {
  for (const cols of [NaN, Infinity, 0, -3, 1.5, '4', 2 ** 53, null]) {
    assert.deepEqual(suggestCompact(section('a'), wide({}), /** @type {any} */ (cols)), { a: stacked(1) }, `${cols}`);
  }
  assert.deepEqual(suggestCompact(section('a'), wide({}), 3), { a: { area: [1, 1, 2, 4] } });
});

test('an id is placed once, and an id that is no string places nothing', () => {
  assert.deepEqual(suggestCompact(section('a', 'a', 7, null, 'b'), wide({ b: { area: [1, 1, 3, 25] } })),
    { b: stacked(1, 2), a: stacked(3) });
});

test('no page-replaceable Array or Set member runs', () => {
  const names = ['map', 'filter', 'flatMap', 'sort', 'includes', 'push'];
  const page = section('right', 'left');
  const frame = wide({ right: { area: [1, 13, 4, 25] }, left: { area: [1, 1, 3, 13] },
    extra: { area: [9, 1, 10, 25] } });
  /** @type {[string, [number, number, number, number]][]} */
  const placed = [['low', [3, 1, 4, 9]], ['high', [1, 9, 3, 17]]];
  const run = () => [suggestCompact(page, frame), readingOrder(placed)];
  const broken = () => { throw new Error('replaced'); };
  /** @param {number} i @returns {unknown} */
  const nest = (i) => (i === names.length ? polluted(Set.prototype, 'has', () => true, run)
    : polluted(Array.prototype, names[i], broken, () => nest(i + 1)));
  assert.deepEqual(nest(0), [{ left: stacked(1, 2), right: stacked(3, 3), extra: stacked(6) },
    [['high', [1, 9, 3, 17]], ['low', [3, 1, 4, 9]]]]);
});

test('readingOrder never reads a line or an area from a hole or from Array.prototype', () => {
  const got = [
    polluted(Array.prototype, 2, 9, () => readingOrder(/** @type {any} */ ([['a', [1, 1]]]))),
    polluted(Array.prototype, 1, [1, 1, 2, 9], () => readingOrder(/** @type {any} */ ([['a']]))),
    readingOrder(/** @type {any} */ ([['a', [1, , 3, 9]], ['b', [2, 2, 4, 3]]])),
    readingOrder(/** @type {any} */ ([[, [1, 1, 2, 9]], ['b', [2, 2, 4, 3]]])),
  ];
  assert.deepEqual(got, [[], [], [['b', [2, 2, 4, 3]]], [['b', [2, 2, 4, 3]]]]);
});

test('built-ins the page replaces after load change nothing the deriver returns', () => {
  const realFinite = Number.isFinite;
  const RealSet = globalThis.Set;
  const lie = class extends RealSet { has() { return true; } };
  let got;
  try {
    Number.isFinite = () => false;
    globalThis.Set = lie;
    got = [suggestCompact(section('a', 'b'), wide({ a: { area: [1, 1, 3, 9] } })), readingOrder([['a', [1, 1, 2, 9]]])];
  } finally {
    Number.isFinite = realFinite;
    globalThis.Set = RealSet;
  }
  assert.deepEqual(got, [{ a: stacked(1, 2), b: stacked(3) }, [['a', [1, 1, 2, 9]]]]);
});
