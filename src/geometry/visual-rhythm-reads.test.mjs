// Captures, blocks, boxes and Tier-1 sets are read as own data, each once per call, with built-ins taken at load: no
// prototype, getter, trap or later replaced built-in decides a measure.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as rhythm from './visual-rhythm.js';

/** Send runtime input through the boundary even when it fails the declared types. @param {unknown} value */
const raw = (value) => /** @type {never} */ (value);
/** @param {unknown} snapshot */
const measure = (snapshot) => rhythm.measureVisualRhythm(raw(snapshot));
/** @param {unknown} a @param {unknown} b */
const kinship = (a, b) => rhythm.compareVisualKinship(raw(a), raw(b));
/** @param {unknown} a @param {unknown} b */
const compare = (a, b) => rhythm.compareVisualRhythm(raw(a), raw(b));

/** @param {string} id @param {number} x @param {number} y @param {object} [extra] */
const block = (id, x, y, extra = {}) => ({ id, box: { x, y, w: 8, h: 8 }, ...extra });
/** @param {unknown} blocks @param {object} [extra] */
const capture = (blocks, extra = {}) => ({ width: 16, height: 16, fold: 8, blocks, ...extra });
const pair = () => [block('a', 0, 0), block('b', 8, 8, { emphasis: 0.5 })];
const BASE = measure(capture(pair()));

const PRESETS = [['web', 1280], ['web', 768], ['web', 375], ['email', 600], ['email', 375], ['tui', 80, 24],
  ['tui', 100, 32], ['tui', 160, 48]];
/** One capture for each Tier-1 preset, two half-size blocks apiece. */
const stage = () => PRESETS.map(([surface, width, rows]) => {
  const w = Number(width), h = rows === undefined ? 800 : Number(rows);
  const half = (/** @type {string} */ id, /** @type {number} */ at) => ({ id, box: { x: at * w / 2, y: at * h / 2,
    w: w / 2, h: h / 2 } });
  return { surface, width: w, height: h, ...(rows !== undefined && { fold: h }), blocks: [half('a', 0), half('b', 1)] };
});
const TIER1 = compare(stage(), stage());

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

/** @param {object} target */
const throwing = (target) => new Proxy(target, {
  get() { throw 'trap'; }, ownKeys() { throw 'trap'; }, getOwnPropertyDescriptor() { throw 'trap'; },
  getPrototypeOf() { throw 'trap'; }, has() { throw 'trap'; },
});
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};

test('a prototype never supplies a fold, an emphasis, a block or a surface', () => {
  polluted(Object.prototype, 'emphasis', 1, () => {
    const plain = [block('a', 0, 0), block('b', 8, 8)];
    assert.deepEqual(measure(capture(plain)).focal.shares, [{ id: 'a', share: 0.5 }, { id: 'b', share: 0.5 }],
      'a block with no emphasis of its own keeps area mass');
  });
  const unfolded = measure({ width: 16, height: 16, blocks: pair() });
  polluted(Object.prototype, 'fold', 4, () => {
    assert.deepEqual(measure({ width: 16, height: 16, blocks: pair() }), unfolded, 'fold defaults to height');
  });
  polluted(Array.prototype, 1, block('b', 8, 8), () => {
    assert.throws(() => measure(capture([block('a', 0, 0), , block('c', 0, 8)])),
      (/** @type {unknown} */ error) => error instanceof TypeError && /unique, nonempty ids/.test(String(error)),
      'a hole is not a block from Array.prototype');
  });
  const before = stage(), after = stage();
  polluted(Object.prototype, 'rows', 1, () => {
    assert.deepEqual(compare(before, after), TIER1, 'a web or email preset has no rows from Object.prototype');
  });
  const bare = stage();
  delete bare[0].surface;
  polluted(Object.prototype, 'surface', 'web', () => {
    assert.throws(() => compare(bare, stage()), /Stage 1 contains an unsupported Tier-1 preset/);
  });
});

test('a getter is never run: a field behind one is refused as no data', () => {
  let runs = 0;
  const getter = (/** @type {unknown} */ value) => ({ get() { runs += 1; return value; }, enumerable: true });
  const cases = [
    Object.defineProperty(block('b', 8, 8), 'emphasis', getter(0.5)),
    Object.defineProperty(block('b', 8, 8), 'id', getter('b')),
    { id: 'b', box: Object.defineProperty({ y: 8, w: 8, h: 8 }, 'x', getter(8)) },
  ];
  for (let i = 0; i < cases.length; i += 1) {
    assert.throws(() => measure(capture([block('a', 0, 0), cases[i]])), /needs own data properties/);
  }
  assert.throws(() => measure(Object.defineProperty(capture(pair()), 'width', getter(16))), TypeError);
  const first = stage();
  Object.defineProperty(first[0], 'surface', getter('web'));
  assert.throws(() => compare(first, stage()), /Stage 1\[0\]\.surface needs own data properties/);
  assert.equal(runs, 0);
});

test('a hostile proxy is refused as data, its own error never passed on', () => {
  const hostile = [throwing(capture(pair())), revoked(), capture(throwing(pair())),
    capture([throwing(block('a', 0, 0))]), capture([{ id: 'a', box: throwing({ x: 0, y: 0, w: 8, h: 8 }) }])];
  const refused = (/** @type {unknown} */ error) => error instanceof TypeError;
  for (let i = 0; i < hostile.length; i += 1) assert.throws(() => measure(hostile[i]), refused, `case ${i}`);
  assert.throws(() => compare(stage(), throwing(stage())), refused, 'a hostile Tier-1 list');
  const items = stage();
  items[3] = throwing(items[3]);
  assert.throws(() => compare(stage(), items), refused, 'a hostile Tier-1 capture');
});

test('each field of a shared input is read once per call', () => {
  /** @type {Map<PropertyKey, number>} */
  const reads = new Map();
  const count = (/** @type {PropertyKey} */ key) => reads.set(key, (reads.get(key) ?? 0) + 1);
  /** @param {object} target */
  const counted = (target) => new Proxy(target, {
    get: (t, key, r) => (count(key), Reflect.get(t, key, r)),
    getOwnPropertyDescriptor: (t, key) => (count(key), Reflect.getOwnPropertyDescriptor(t, key)),
  });
  const box = counted({ x: 0, y: 0, w: 8, h: 8 });
  const one = capture([{ id: 'a', box }, { id: 'b', box: { x: 8, y: 8, w: 8, h: 8 } }, { id: 'c', box }]);
  const result = kinship(one, one);
  assert.equal(result.score, 1);
  assert.deepEqual([...reads.values()].filter((count) => count !== 1), [], JSON.stringify([...reads]));
  assert.deepEqual([...reads.keys()].sort(), ['h', 'w', 'x', 'y']);
});

test('built-ins replaced after load change no measure', () => {
  /** @type {[object, PropertyKey, unknown][]} */
  const swaps = [
    [Array.prototype, 'toSorted', () => []], [Array.prototype, 'sort', () => []], [Array.prototype, 'map', () => []],
    [Array.prototype, 'reduce', () => 0], [Array.prototype, 'flatMap', () => []], [Array.prototype, 'find', () => {}],
    [Array.prototype, 'push', () => 0], [Array.prototype, Symbol.iterator, function* () {}],
    [Array, 'isArray', () => false], [Math, 'max', () => 0], [Math, 'min', () => 0], [Math, 'abs', () => 0],
    [Number, 'isFinite', () => false], [String.prototype, 'trim', () => ''], [Set.prototype, 'has', () => true],
    [Map.prototype, 'get', () => undefined], [Map.prototype, 'set', () => new Map()],
  ];
  for (let i = 0; i < swaps.length; i += 1) {
    const [owner, key, value] = swaps[i];
    const one = capture(pair()), before = stage(), after = stage();
    /** @type {unknown[]} */ let got = [];
    polluted(owner, key, value, () => {
      try {
        got = [measure(one), compare(before, after)];
      } catch (error) {
        got = [error];
      }
    });
    assert.deepEqual(got, [BASE, TIER1], String(key));
  }
});
