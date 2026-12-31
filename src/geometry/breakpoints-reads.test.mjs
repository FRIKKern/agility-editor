import assert from 'node:assert/strict';
import test from 'node:test';
import * as breakpoints from './breakpoints.js';
import { snapshot } from './snapshot.js';

/** Send runtime input through the boundary even when it fails the declared types. */
const { selectFrame, gridSnapshot, areaToRect, rectToArea } = /** @type {any} */ (breakpoints);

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
const refused = { name: 'RangeError', message: /^expected / };
const box = () => ({ width: 100, cols: 4, rowHeight: 20, columnGap: 4, rowGap: 2 });

test('a frame choice is an own compact or wide, never from Object.prototype, a getter or a trap', () => {
  for (const key of ['override', 'pin']) {
    polluted(Object.prototype, key, 'compact', () => {
      assert.equal(selectFrame(1440), 'wide');
      assert.equal(selectFrame(1440, {}), 'wide');
    });
  }
  assert.equal(selectFrame(360, { override: 'banana' }), 'compact', 'only compact or wide is a frame');
  assert.equal(selectFrame(1440, { pin: 7, override: '' }), 'wide');
  assert.equal(selectFrame(1440, null), 'wide', 'no options is no choice');
  let ran = false;
  const options = { get override() { ran = true; return 'compact'; } };
  assert.equal(selectFrame(1440, options), 'wide');
  assert.equal(ran, false, 'a getter does not run');
  assert.equal(selectFrame(1440, throwing({})), 'wide');
  assert.equal(selectFrame(1440, revoked()), 'wide');
});

test('a width that is not a number is unknown and gets the wide default without running code', () => {
  let ran = false;
  assert.equal(selectFrame({ valueOf() { ran = true; return 1; } }), 'wide');
  assert.equal(ran, false);
  assert.equal(selectFrame('500'), 'wide');
  assert.equal(selectFrame(throwing({})), 'wide');
  assert.equal(selectFrame(500), 'compact');
});

test('a grid box takes its origin and gaps as own data, never from Object.prototype', () => {
  const bare = () => ({ width: 100, cols: 4, rowHeight: 20 });
  const plain = gridSnapshot(bare());
  for (const [key, value] of [['left', 500], ['top', 500], ['columnGap', 30], ['rowGap', 30]]) {
    polluted(Object.prototype, key, value, () => {
      assert.deepEqual(gridSnapshot(bare()), plain, String(key));
      assert.deepEqual(areaToRect(gridSnapshot(bare()), [1, 1, 2, 2]), { x: 0, y: 0, width: 25, height: 20 },
        String(key));
    });
  }
  let ran = false;
  const sneaky = { ...box(), get left() { ran = true; return 9; } };
  assert.equal(gridSnapshot(sneaky).colStart[0], 0);
  assert.equal(ran, false, 'a getter does not run');
});

test('a grid box with a bad count, size or gap is refused, and a trap error never escapes', () => {
  for (const bad of [{ cols: 0 }, { cols: 2.5 }, { cols: -1 }, { cols: '4' }, { cols: 2 ** 32 }, { width: NaN },
    { width: Infinity }, { rowHeight: 0 }, { rowHeight: -1 }, { columnGap: -5 }, { rowGap: NaN }, { left: Infinity },
    { top: '3' }, { width: Number.MAX_VALUE, left: Number.MAX_VALUE }]) {
    assert.throws(() => gridSnapshot({ ...box(), ...bad }), refused, JSON.stringify(bad));
  }
  for (const bad of [undefined, null, 7, throwing({}), revoked()]) {
    assert.throws(() => gridSnapshot(bad), refused);
  }
});

test('an area is four own lines inside the grid, never filled from Array.prototype or its iterator', () => {
  const grid = gridSnapshot(box());
  polluted(Array.prototype, 1, 2, () => {
    // eslint-disable-next-line no-sparse-arrays
    assert.throws(() => areaToRect(grid, [1, , 2, 3]), refused);
  });
  let rect;
  polluted(Array.prototype, Symbol.iterator, function* () { yield 1; yield 1; yield 2; yield 2; }, () => {
    rect = areaToRect(grid, [1, 2, 2, 3]);
  });
  assert.deepEqual(rect, { x: 26, y: 0, width: 22, height: 20 }, 'a replaced iterator does not pick the lines');
  for (const bad of [[1, 1, 2, 99], [1, 0, 2, 2], [2, 1, 2, 2], [1, 2, 2, 2], [1, 1, 2], [1, 1, 2, 2, 3],
    ['1', 1, 2, 2], [1.5, 1, 2, 2], { 0: 1, 1: 1, 2: 2, 3: 2, length: 4 }, throwing([1, 1, 2, 2]), revoked()]) {
    assert.throws(() => areaToRect(grid, bad), refused);
  }
});

test('a grid is read as own data: a missing top is 0, not Object.prototype.top, and a trap is refused', () => {
  const measured = snapshot({ left: 0, cols: [10, 10], rows: [20], columnGap: 0, rowGap: 0 });
  polluted(Object.prototype, 'top', 500, () => {
    assert.deepEqual(areaToRect(measured, [1, 1, 2, 2]), { x: 0, y: 0, width: 10, height: 20 });
    assert.deepEqual(rectToArea(measured, { x: 0, y: 0, width: 10, height: 20 }), [1, 1, 2, 2]);
  });
  for (const bad of [throwing(measured), revoked(), { ...measured, colEnd: [10] }, { ...measured, pitch: 0 },
    { ...measured, colStart: [0, NaN] }, { ...measured, colStart: [] , colEnd: [] }, { ...measured, top: '1' }]) {
    assert.throws(() => areaToRect(bad, [1, 1, 2, 2]), refused);
    assert.throws(() => rectToArea(bad, { x: 0, y: 0, width: 10, height: 20 }), refused);
  }
});

test('a rect is four own finite numbers, and an area past the safe line range is refused', () => {
  const grid = gridSnapshot(box());
  let ran = false;
  const sneaky = { x: 0, y: 0, width: 10, get height() { ran = true; return 20; } };
  assert.throws(() => rectToArea(grid, sneaky), refused);
  assert.equal(ran, false, 'a getter does not run');
  polluted(Object.prototype, 'height', 20, () => {
    assert.throws(() => rectToArea(grid, { x: 0, y: 0, width: 10 }), refused);
  });
  for (const bad of [{ x: NaN, y: 0, width: 1, height: 1 }, { x: 0, y: 0, width: Infinity, height: 1 },
    { x: 0, y: 1e300, width: 1, height: 1 }, throwing({}), revoked(), null]) {
    assert.throws(() => rectToArea(grid, bad), refused);
    assert.throws(() => rectToArea(grid, bad, [1, 1, 2, 2]), refused);
  }
  assert.throws(() => rectToArea(grid, { x: 0, y: 0, width: 1, height: 1 }, [1, 1, 2, 99]), refused);
  assert.throws(() => rectToArea(grid, { x: 0, y: 0, width: 1, height: 1 }, []), refused);
  // A start edge pulled a whole safe-integer range down moves no line past it.
  const home = areaToRect(grid, [1, 1, 2, 2]);
  assert.throws(() => rectToArea(grid, { ...home, y: home.y + 2 ** 60 }, [1, 1, 2, 2]), refused);
});

test('one list given as both column edges is read once, so a changing proxy cannot make a width', () => {
  let reads = 0;
  const shifty = new Proxy([0], {
    getOwnPropertyDescriptor(target, key) {
      if (key !== '0') return Reflect.getOwnPropertyDescriptor(target, key);
      reads += 1;
      return { value: reads === 1 ? 0 : 100, writable: true, enumerable: true, configurable: true };
    },
  });
  const grid = { colStart: shifty, colEnd: shifty, cg: 0, rg: 0, pitch: 20, top: 0 };
  assert.deepEqual(areaToRect(grid, [1, 1, 2, 2]), { x: 0, y: 0, width: 0, height: 20 });
  assert.equal(reads, 1);
});

test('a rect whose bottom or right edge overflows is refused', () => {
  const M = Number.MAX_VALUE;
  assert.throws(() => areaToRect(gridSnapshot({ width: 1, cols: 1, rowHeight: M, top: M }), [1, 1, 2, 2]), refused);
  const wide = { colStart: [M], colEnd: [M], cg: 0, rg: 0, pitch: 1, top: 0 };
  assert.equal(areaToRect(wide, [1, 1, 2, 2]).width, 0, 'an edge at the range end is still a rect');
  assert.deepEqual(areaToRect({ ...wide, colStart: [M / 2] }, [1, 1, 2, 2]),
    { x: M / 2, y: 0, width: M / 2, height: 1 });
  assert.throws(() => areaToRect({ ...wide, colStart: [-M] }, [1, 1, 2, 2]), refused, 'a right edge too far right');
});

test('own valid input still reads as before', () => {
  const grid = gridSnapshot({ ...box(), left: 3, top: 5 });
  assert.deepEqual(grid.colStart, [3, 29, 55, 81]);
  assert.deepEqual(grid.colEnd, [25, 51, 77, 103]);
  assert.deepEqual([grid.cols, grid.rows, grid.cg, grid.rg, grid.rowMin, grid.pitch, grid.top],
    [[22, 22, 22, 22], [20], 4, 2, 20, 22, 5]);
  assert.deepEqual(areaToRect(grid, [2, 2, 4, 4]), { x: 29, y: 27, width: 48, height: 42 });
  assert.deepEqual(rectToArea(grid, { x: 29, y: 27, width: 48, height: 42 }), [2, 2, 4, 4]);
  assert.deepEqual(rectToArea(grid, { x: 29, y: 27, width: 48, height: 42 }, null), [2, 2, 4, 4]);
  assert.equal(selectFrame(360, { pin: 'compact', override: null }), 'compact');
});
