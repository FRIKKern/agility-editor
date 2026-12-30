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
const SENTINEL = new Error('trap');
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
