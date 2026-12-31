import assert from 'node:assert/strict';
import test from 'node:test';
import * as snap from './snap.js';
import { snapshot } from './snapshot.js';
import * as breakpoints from './breakpoints.js';

/** Send runtime input through the boundary even when it fails the declared types. */
const { snapColumn, snapRow } = /** @type {any} */ (snap);
const { gridSnapshot, rectToArea } = /** @type {any} */ (breakpoints);

/** Runs `run` with `key` set on `proto`, and takes it off again whatever happens. Array.prototype is a list, so an
 * index planted on it grows its length: that is put back too, last.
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
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};

// The grid of snap.test.mjs: 24 columns of 40 px with 10 px gaps from x = 0, so line l sits at (l - 1) * 50 and the
// right edge (line 25) at 1200; six rows of 20 px with 10 px gaps, pitch 30.
const grid = () => snapshot({ left: 0, cols: Array(24).fill(40), rows: Array(6).fill(20), columnGap: 10, rowGap: 10 });

test('snapColumn takes no field from Object.prototype', () => {
  const m = grid();
  polluted(Object.prototype, 'colStart', m.colStart, () => polluted(Object.prototype, 'colEnd', m.colEnd,
    () => polluted(Object.prototype, 'cg', m.cg, () => {
      assert.equal(snapColumn({}, 5, 30, 1, 25), 5, 'an inherited grid does not move the line');
      assert.equal(snapColumn({ colStart: m.colStart, colEnd: m.colEnd }, 5, 30, 1, 25), 5, 'an inherited gap');
    })));
});

test('snapColumn takes no edge from Array.prototype, past the grid or in a hole', () => {
  // Past the right edge the next track would be Array.prototype[24]: it must not let the line leave the grid.
  polluted(Array.prototype, 24, 0, () => assert.equal(snapColumn(grid(), 25, 100, 1, 30), 25));
  const m = grid();
  const holed = m.colStart.slice();
  delete holed[3];
  polluted(Array.prototype, 3, m.colStart[3], () => {
    assert.equal(snapColumn({ ...m, colStart: holed }, 5, 30, 1, 25), 5, 'a list with a hole is no list');
  });
});

test('snapColumn runs no getter, no valueOf and no proxy get trap', () => {
  let ran = 0;
  const m = grid();
  const getter = { ...m, get cg() { ran += 1; return 10; } };
  assert.equal(snapColumn(getter, 5, 30, 1, 25), 5, 'a gap behind a getter is no gap');
  const number = { valueOf() { ran += 1; return 30; } };
  assert.equal(snapColumn(m, 5, number, 1, 25), 5, 'a distance that is not a number');
  assert.equal(snapColumn(m, 5, 30, 1, { valueOf() { ran += 1; return 25; } }), 5, 'a bound that is not a number');
  assert.equal(ran, 0, 'no getter or valueOf ran');
  /** @type {string[]} */ const traps = [];
  const watched = new Proxy(m, {
    get(target, key, receiver) { traps.push('get'); return Reflect.get(target, key, receiver); },
  });
  assert.equal(snapColumn(watched, 5, 30, 1, 25), 6, 'a proxy over own data reads as that data');
  assert.deepEqual(traps, [], 'no get trap ran');
});

test('snapColumn reads one list given as both edges, and each edge, once', () => {
  const m = grid();
  /** @type {Map<PropertyKey, number>} */ const reads = new Map();
  const count = (/** @type {PropertyKey} */ key) => reads.set(key, (reads.get(key) ?? 0) + 1);
  const edges = new Proxy(m.colStart, {
    get(target, key, receiver) { count(key); return Reflect.get(target, key, receiver); },
    getOwnPropertyDescriptor(target, key) { count(key); return Reflect.getOwnPropertyDescriptor(target, key); },
  });
  // Both edges at each line start, so every track has no width: line l sits at (l - 1) * 50, an inner half is 0 and
  // an outer one (0 - 10 + 1) / 2. From line 5 (200), 100 px puts the pointer at 300: it passes line 6 + gap (260),
  // stops short of line 7 + gap (310) and is not back past line 7 - gap (290), so it lands on line 7.
  assert.equal(snapColumn({ ...m, colStart: edges, colEnd: edges }, 5, 100, 1, 25), 7);
  const want = ['length'];
  for (let i = 0; i < 24; i += 1) want.push(String(i));
  for (const key of want) assert.equal(reads.get(key), 1, `${key} read ${reads.get(key) ?? 0} times, not once`);
  assert.equal(reads.size, want.length, 'no other key is read');
});

test('snapColumn never throws on a hostile proxy', () => {
  const m = grid();
  assert.equal(snapColumn(throwing({}), 5, 30, 1, 25), 5);
  assert.equal(snapColumn(revoked(), 5, 30, 1, 25), 5);
  assert.equal(snapColumn({ ...m, colStart: throwing([]) }, 5, 30, 1, 25), 5);
  assert.equal(snapColumn({ ...m, colEnd: throwing([]) }, 5, 30, 1, 25), 5);
});

test('snapColumn holds the line when an edge overflows', () => {
  // The right edge colEnd[1] + cg is Infinity, so a 1 px move left of it stepped a whole track.
  const m = { colStart: [0, 100], colEnd: [50, Number.MAX_VALUE], cg: Number.MAX_VALUE };
  assert.equal(snapColumn(m, 3, -1, 1, 3), 3);
});

test('snapRow takes no field from Object.prototype and runs no getter or valueOf', () => {
  polluted(Object.prototype, 'pitch', 30, () => polluted(Object.prototype, 'rg', 10, () => {
    assert.equal(snapRow({}, 3, 40), 3, 'an inherited pitch does not move the line');
  }));
  let ran = 0;
  const m = grid();
  assert.equal(snapRow({ ...m, get pitch() { ran += 1; return 30; } }, 3, 40), 3);
  assert.equal(snapRow(m, 3, { valueOf() { ran += 1; return 40; } }), 3);
  assert.equal(ran, 0, 'no getter or valueOf ran');
});

test('snapRow never throws on a hostile proxy', () => {
  assert.equal(snapRow(throwing({}), 3, 40), 3);
  assert.equal(snapRow(revoked(), 3, 40), 3);
});

test('snapRow holds the line for a pitch that is not a positive finite number', () => {
  const m = grid();
  assert.equal(snapRow({ ...m, pitch: 0 }, 3, 40), 3, 'a zero pitch stepped to Infinity');
  assert.equal(snapRow({ ...m, pitch: NaN }, 3, 40), 3, 'a NaN pitch');
  assert.equal(snapRow({ ...m, pitch: -1 }, 3, 40), 3, 'a negative pitch');
  assert.equal(snapRow({ ...m, pitch: Infinity }, 3, 40), 3, 'an infinite pitch');
});

test('a row step that overflows from valid input still reaches rectToArea, which refuses it', () => {
  const g = gridSnapshot({ width: 40, cols: 1, rowHeight: 0.5 });
  assert.equal(snapRow(g, 1, 1e308), Infinity, '1e308 / 0.5 rows is past every number');
  assert.throws(() => rectToArea(g, { x: 0, y: 1e308, width: 40, height: 1 }, [1, 1, 2, 2]),
    { name: 'RangeError', message: /^expected / });
  // A grid far up puts a rect far down an infinite distance away: that too is a step rectToArea refuses.
  const far = gridSnapshot({ width: 40, cols: 1, rowHeight: 20, top: -1e308 });
  assert.equal(snapRow(far, 1, Infinity), Infinity);
  assert.throws(() => rectToArea(far, { x: 0, y: Number.MAX_VALUE, width: 40, height: 1 }, [1, 1, 2, 2]),
    { name: 'RangeError', message: /^expected / });
});

test('a column pointer an infinite distance off steps to the bound it heads for', () => {
  assert.equal(snapColumn(grid(), 5, Infinity, 1, 25), 25);
  assert.equal(snapColumn(grid(), 5, -Infinity, 3, 25), 3);
  assert.equal(snapColumn(grid(), 5, NaN, 1, 25), 5, 'a NaN distance stays');
});
