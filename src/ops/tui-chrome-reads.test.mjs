// Frame options and lines are read as own data once per call within a budget, with built-ins taken at load: a page
// that plants prototype members or replaces built-ins later changes no glyph, width or row.
import assert from 'node:assert/strict';
import test from 'node:test';
import { measureCellWidth, renderTuiFrameChrome, selectBorderCharset } from './tui-chrome.js';

// Taken before any test plants anything, so putting things back never goes through what a test planted.
const { defineProperty: define, getOwnPropertyDescriptor: describe, getPrototypeOf: protoOf } = Object;
const SEGMENTS = protoOf(new Intl.Segmenter('und', { granularity: 'grapheme' }).segment(''));
const SEGMENT_ITERATOR = protoOf(SEGMENTS[Symbol.iterator].call(new Intl.Segmenter().segment('')));
const ARRAY_LENGTH = Array.prototype.length;
const FRAME = ['┏━━━━━━━━┓', '┃ 界🙂 a ┃', '┣━━━━━━━━┫', '┃ Ready  ┃',
  '┗━━━━━━━━┛'].join('\n');
const draw = () => renderTuiFrameChrome(['界🙂\u0007a'], { cols: 10, focused: true, status: ' Ready ' });

/** A descriptor with no prototype, so a planted Object.prototype.get or set cannot spoil it. @param {object} fields
 * @returns {PropertyDescriptor} */
const data = (fields) => /** @type {PropertyDescriptor} */ ({ __proto__: null, ...fields });

/** Runs `run` with each [target, key, value] planted, and puts every one back whatever happens.
 * @param {[object, PropertyKey, unknown][]} plants @param {() => void} run */
function planted(plants, run) {
  const saved = plants.map(([target, key]) => /** @type {const} */ ([target, key, describe(target, key)]));
  try {
    for (const [target, key, value] of plants) {
      define(target, key, data({ value, configurable: true, writable: true, enumerable: false }));
    }
    run();
  } finally {
    for (const [target, key, had] of saved) {
      delete /** @type {any} */ (target)[key];
      if (had) define(target, key, data(had));
    }
    define(Array.prototype, 'length', data({ value: ARRAY_LENGTH }));
  }
}

/** A replacement that counts its calls and throws. @param {object} target @param {PropertyKey} key
 * @param {{ calls: number }} seen @returns {[object, PropertyKey, unknown]} */
const spy = (target, key, seen) => [target, key, () => { seen.calls++; throw new Error(`${String(key)} ran`); }];

test('a page that replaces built-ins after load changes no glyph, width or row', () => {
  const seen = { calls: 0 };
  const plants = [
    spy(RegExp.prototype, 'exec', seen), spy(RegExp.prototype, 'test', seen), spy(RegExp.prototype, Symbol.replace,
      seen), spy(String.prototype, Symbol.iterator, seen), spy(String.prototype, 'codePointAt', seen),
    spy(String.prototype, 'slice', seen), spy(String.prototype, 'repeat', seen), spy(String.prototype, 'trim', seen),
    spy(String.prototype, 'replace', seen), spy(Intl.Segmenter.prototype, 'segment', seen),
    spy(SEGMENTS, Symbol.iterator, seen), spy(SEGMENT_ITERATOR, 'next', seen), spy(Object, 'getOwnPropertyDescriptor',
      seen), spy(Object, 'hasOwn', seen), spy(Object, 'getPrototypeOf', seen), spy(Array, 'isArray', seen),
    spy(Number, 'isSafeInteger', seen), spy(Map.prototype, 'get', seen), spy(Map.prototype, 'set', seen),
    spy(Map.prototype, 'has', seen), spy(Array.prototype, 'push', seen), spy(Array.prototype, 'join', seen),
    spy(Reflect, 'apply', seen),
  ];
  planted(plants, () => {
    assert.equal(draw(), FRAME);
    assert.equal(measureCellWidth('界🙂é'), 5);
    assert.equal(selectBorderCharset({ unicode: false }).horizontal, '-');
  });
  assert.equal(seen.calls, 0);
  assert.equal(draw(), FRAME);
});

test('replaced error constructors still leave a real TypeError and RangeError', () => {
  /** @type {any[]} */ const caught = [];
  planted([[globalThis, 'TypeError', Error], [globalThis, 'RangeError', Error]], () => {
    for (const run of [() => renderTuiFrameChrome([], { cols: 2 }),
      () => renderTuiFrameChrome(/** @type {any} */ ([1])),
      () => measureCellWidth(/** @type {any} */ (1))]) {
      try { run(); } catch (error) { caught.push(error); }
    }
  });
  assert.deepEqual(caught.map((error) => error.constructor), [RangeError, TypeError, TypeError]);
});

test('Object.prototype and Array.prototype supply no option, line or descriptor field', () => {
  planted([[Object.prototype, 'cols', 40], [Object.prototype, 'status', 'planted'], [Object.prototype, 'unicode',
    false], [Object.prototype, 'focused', true], [Object.prototype, 'get', () => 'got'], [Object.prototype, 'set',
    () => {}], [Object.prototype, 'value', 'planted']], () => {
    assert.equal(renderTuiFrameChrome(['a'], { cols: 5 }), '┌───┐\n│ a │\n└───┘');
    assert.equal(selectBorderCharset({}).horizontal, '─');
  });
  const sparse = Array(2);
  sparse[1] = 'b';
  planted([[Array.prototype, 0, 'planted']], () => {
    assert.throws(() => renderTuiFrameChrome(sparse, { cols: 6 }), /frame line 0 must be a string/u);
  });
});

test('each option and line is described once, and no getter runs', () => {
  /** @type {PropertyKey[]} */ const opts = [], lines = [];
  /** @param {PropertyKey[]} log */
  const watch = (/** @type {object} */ target, log) => new Proxy(target, {
    getOwnPropertyDescriptor(object, key) { log.push(key); return Reflect.getOwnPropertyDescriptor(object, key); },
    get() { throw new Error('get ran'); },
  });
  const frame = renderTuiFrameChrome(watch(['a', 'b'], lines), watch({ cols: 5, status: 's' }, opts));
  assert.equal(frame, '┌───┐\n│ a │\n│ b │\n├───┤\n│ s │\n└───┘');
  assert.deepEqual(opts, ['unicode', 'focused', 'cols', 'status']);
  assert.deepEqual(lines, ['length', '0', '1']);
});

test('hostile proxies are refused as data with fresh errors, and no coercion runs', () => {
  const trap = new Error('trap');
  const throwing = (/** @type {object} */ target) => new Proxy(target, {
    getOwnPropertyDescriptor() { throw trap; }, getPrototypeOf() { throw trap; }, get() { throw trap; },
  });
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  /** @param {() => unknown} run @param {RegExp} words */
  const refused = (run, words) => assert.throws(run, (error) => error !== trap && error instanceof TypeError
    && words.test(/** @type {Error} */ (error).message));
  refused(() => selectBorderCharset(throwing({})), /data record/u);
  refused(() => renderTuiFrameChrome([], new Proxy({}, { getOwnPropertyDescriptor() { throw trap; } })),
    /unicode must be a data property/u);
  refused(() => renderTuiFrameChrome(throwing([]), { cols: 6 }), /length must be a data property/u);
  refused(() => renderTuiFrameChrome(proxy, { cols: 6 }), /frame lines must be an array/u);
  const coerced = /** @type {any} */ ({
    [Symbol.toPrimitive]() { throw trap; }, valueOf() { throw trap; }, toString() { throw trap; },
  });
  assert.throws(() => renderTuiFrameChrome([], { cols: coerced }), RangeError);
  refused(() => renderTuiFrameChrome([], { status: coerced }), /status must be a string/u);
  refused(() => renderTuiFrameChrome([coerced]), /frame line 0 must be a string/u);
});

test('a list past 65535 lines is refused before any line is read', () => {
  let reads = 0;
  const long = new Proxy([], {
    getOwnPropertyDescriptor(object, key) {
      if (key === 'length') return { value: 65536, writable: true, enumerable: false, configurable: false };
      reads++;
      return { value: 'x', writable: true, enumerable: true, configurable: true };
    },
  });
  assert.throws(() => renderTuiFrameChrome(long, { cols: 6 }), /valid array length/u);
  assert.equal(reads, 0);
  const most = Array(65535).fill('');
  assert.equal(renderTuiFrameChrome(most, { cols: 4 }).split('\n').length, 65537);
});
