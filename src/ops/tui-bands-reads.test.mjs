import assert from 'node:assert/strict';
import test from 'node:test';
import { drawGroup as draw, paneGroups as groupsOf, readBands as read, tuiBands as bandsOf } from './tui-bands.js';

// Runtime input goes through the boundary even when it fails the declared types.
const tuiBands = (/** @type {any} */ panes, /** @type {any} */ cols) => bandsOf(panes, cols);
const paneGroups = (/** @type {any} */ panes, /** @type {any} */ cols) => groupsOf(panes, cols);
const drawGroup = (/** @type {any} */ group, /** @type {any} */ rows, /** @type {any} */ focused) =>
  draw(group, rows, focused);
const readBands = (/** @type {any} */ text, /** @type {any} */ cols, /** @type {any} */ add) => read(text, cols, add);

const left = () => ({ id: 'a', area: [1, 1, 3, 60] });
const right = () => ({ id: 'b', area: [1, 62, 3, 121] });
const rows = (/** @type {any} */ pane) => [pane.id];
const focused = (/** @type {any} */ pane) => pane.id === 'a';
const frameOf = (/** @type {any[]} */ panes, cols = 120) =>
  paneGroups(panes, cols).flatMap((group) => drawGroup(group, rows, focused)).join('\n');
const SENTINEL = new Error('trap');
/** A proxy whose every trap throws SENTINEL. @param {object} target */
const throwing = (target) => new Proxy(target, {
  get() { throw SENTINEL; }, ownKeys() { throw SENTINEL; }, getOwnPropertyDescriptor() { throw SENTINEL; },
  getPrototypeOf() { throw SENTINEL; }, has() { throw SENTINEL; },
});
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
};
/** A fresh TypeError of this module's own, never the trap's error. @param {unknown} error */
const fresh = (error) => error instanceof TypeError && error !== SENTINEL;

/** Runs `run` with `key` set on `proto` by `entry`, then puts it back, and Array.prototype's length with it.
 * @param {object} proto @param {PropertyKey} key @param {PropertyDescriptor} entry @param {() => void} run */
function planted(proto, key, entry, run) {
  const length = Array.prototype.length, had = Object.getOwnPropertyDescriptor(proto, key);
  Object.defineProperty(proto, key, Object.assign(Object.create(null), { configurable: true }, entry));
  try {
    run();
  } finally {
    delete proto[/** @type {keyof object} */ (key)];
    if (had) Object.defineProperty(proto, key, had);
    Array.prototype.length = length;
    assert.equal(Array.prototype.length, 0);
  }
}

test('a page replacing Array, String, RegExp, Map and Segmenter built-ins changes no band, frame or reading', () => {
  const panes = [left(), right()], expected = { bands: tuiBands(panes, 120), frame: frameOf(panes) };
  const segments = Object.getPrototypeOf(new Intl.Segmenter().segment(''));
  const targets = [
    [Array.prototype, ['map', 'flatMap', 'push', 'pop', 'reduce', 'forEach', 'some', 'find', 'includes', 'entries',
      'at', 'filter', Symbol.iterator]],
    [String.prototype, ['split', 'matchAll', 'repeat', 'trimEnd', 'startsWith', 'endsWith', 'slice', 'indexOf']],
    [RegExp.prototype, ['test', 'exec', Symbol.matchAll]], [Map.prototype, ['get', 'set']],
    [segments, [Symbol.iterator]],
  ];
  const saved = targets.map(([target, keys]) => keys.map((key) => Object.getOwnPropertyDescriptor(target, key)));
  /** @type {any} */ let got;
  // Index loops only: the test itself must not step through a tampered iterator.
  try {
    for (let at = 0; at < targets.length; at++) {
      for (let k = 0; k < targets[at][1].length; k++) {
        Object.defineProperty(targets[at][0], targets[at][1][k], { value() { throw new Error('tampered'); } });
      }
    }
    const groups = paneGroups(panes, 120);
    got = { bands: tuiBands(panes, 120), groups, lines: drawGroup(groups[0], rows, focused) };
    got.read = readBands(expected.frame, 120, () => {});
  } finally {
    for (let at = 0; at < targets.length; at++) {
      for (let k = 0; k < targets[at][1].length; k++) {
        Object.defineProperty(targets[at][0], targets[at][1][k], saved[at][k]);
      }
    }
  }
  assert.deepEqual(JSON.parse(JSON.stringify(got.bands)), JSON.parse(JSON.stringify(expected.bands)));
  assert.equal(got.groups.length, 1);
  assert.equal(got.lines.join('\n'), expected.frame);
  assert.deepEqual(got.read.map((/** @type {any} */ pane) => pane.rows), [['a'], ['b']]);
});

test('a getter or a valueOf is never run: a pane, group, width or row behind one is refused', () => {
  let runs = 0;
  const cols = { valueOf() { runs += 1; return 120; } };
  assert.deepEqual(tuiBands([left(), right()], cols), []);
  assert.throws(() => paneGroups([left(), right()], cols), fresh);
  const lazy = { area: [1, 62, 3, 121], get id() { runs += 1; return 'b'; } };
  assert.deepEqual(paneGroups([left(), lazy], 120).map((group) => group.columns.length), [1, 1]);
  const group = { widths: [80], get columns() { runs += 1; return [[left()]]; } };
  assert.throws(() => drawGroup(group, rows, focused), fresh);
  assert.throws(() => drawGroup({ columns: [[left()]], widths: [cols] }, rows, focused), fresh);
  const row = { toString() { runs += 1; return 'x'; } };
  assert.throws(() => drawGroup({ columns: [[left()]], widths: [80] }, () => [row], focused), fresh);
  const text = { split() { runs += 1; return []; } };
  assert.throws(() => readBands(text, 120, () => {}), fresh);
  assert.equal(runs, 0);
});

test('a hostile or revoked proxy throws a fresh TypeError, never the trap\'s own error', () => {
  for (const panes of [throwing([]), revoked()]) assert.throws(() => paneGroups(panes, 120), fresh);
  assert.deepEqual(tuiBands(throwing([]), 120), []);
  const hostile = throwing({}), groups = paneGroups([left(), hostile], 120);
  assert.equal(groups.length, 2, 'a pane behind a hostile proxy stands alone');
  assert.equal(groups[1].columns[0][0], hostile);
  for (const group of [throwing({}), { columns: throwing([]), widths: [80] }, { columns: [throwing([])], widths: [80] },
    { columns: [[left()]], widths: throwing([]) }, revoked()]) {
    assert.throws(() => drawGroup(group, rows, focused), fresh);
  }
  assert.throws(() => drawGroup({ columns: [[left()]], widths: [80] }, () => throwing([]), focused), fresh);
});

test('a list is its own indexes and length only: a hole, an extra key or a lying length is no list', () => {
  const extra = Object.assign([left(), right()], { more: left() });
  const long = new Proxy([left(), right()], {
    getOwnPropertyDescriptor: (target, key) => (key === 'length'
      ? { value: 3, writable: true, enumerable: false, configurable: false }
      : Reflect.getOwnPropertyDescriptor(target, key)),
  });
  for (const panes of [extra, long, [left(), , right()]]) assert.throws(() => paneGroups(panes, 120), fresh);
  planted(Array.prototype, 1, { value: right() }, () => {
    assert.throws(() => paneGroups([left(), , right()], 120), fresh, 'a hole is not read from Array.prototype');
    assert.throws(() => drawGroup({ columns: [[left()]], widths: [80] }, () => ['x', , 'y'], focused), fresh);
  });
  assert.throws(() => paneGroups([left()], '120'), fresh, 'cols is a whole number');
});

test('lists are written as own data: an Array.prototype setter never runs and a frozen row list is not changed', () => {
  const panes = [left(), right()], frame = frameOf(panes);
  let runs = 0;
  planted(Array.prototype, 0, { set() { runs += 1; }, get() { return undefined; } }, () => {
    assert.equal(frameOf(panes), frame);
    assert.deepEqual(readBands(frame, 120, () => {})?.map((pane) => pane.rows[0]), ['a', 'b']);
  });
  planted(Object.prototype, 'bottom', { set() { runs += 1; }, get() { return 7; } }, () => {
    assert.deepEqual(readBands(frame, 120, () => {})?.map((pane) => pane.bottom), [2, 2]);
  });
  assert.equal(runs, 0);
  const short = Object.freeze(['a']);
  const tall = drawGroup({ columns: [[left()], [right()]], widths: [59, 59] },
    (/** @type {any} */ pane) => (pane.id === 'a' ? short : ['b', 'b', 'b']), focused);
  assert.equal(tall.length, 5);
  assert.deepEqual(short, ['a']);
});
