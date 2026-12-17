// Blocks, options and rects are read as own data: no prototype, getter, trap or replaced built-in decides a size.
import assert from 'node:assert/strict';
import test from 'node:test';
import { computeMinRowsForText as rowsOf, detectTextClipping as clipOf, measureTextBlock as measureOf }
  from './text-fit.js';

/** Send runtime input through the boundary even when it fails the declared types.
 * @param {unknown} block @param {unknown} [opts] */
const measure = (block, opts) => measureOf(/** @type {any} */ (block), /** @type {any} */ (opts));
/** @param {unknown} block @param {unknown} rect @param {unknown} [opts] */
const clip = (block, rect, opts) => clipOf(/** @type {any} */ (block), /** @type {any} */ (rect),
  /** @type {any} */ (opts));
/** @param {unknown} block @param {number} width @param {number} pitch @param {unknown} [opts] */
const rows = (block, width, pitch, opts) => rowsOf(/** @type {any} */ (block), width, pitch, /** @type {any} */ (opts));

const BLANK = { lineCount: 0, requiredHeight: 0, requiredWidth: 0, maxTokenWidth: 0, horizontalOverflow: false };
const NOTE = { lineCount: 1, requiredHeight: 20, requiredWidth: 32, maxTokenWidth: 32, horizontalOverflow: false };

/** Runs `run` with `key` set on `proto`, and takes it off again whatever happens; Array.prototype's length is put
 * back too. @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => void} run */
function polluted(proto, key, value, run) {
  const length = Array.prototype.length;
  const had = Object.getOwnPropertyDescriptor(proto, key);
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

/** A proxy whose every trap throws. */
const hostile = () => new Proxy({}, new Proxy({}, { get() { throw new Error('trap'); } }));

test('Object.prototype supplies no copy, heading or type to a block', () => {
  polluted(Object.prototype, 'text', 'planted words that wrap', () => {
    assert.deepEqual(measure({}), BLANK);
    assert.deepEqual(measure({ type: 'paragraph' }), BLANK);
  });
  polluted(Object.prototype, 'heading', 'Planted heading', () => {
    assert.deepEqual(measure('note'), NOTE);
    assert.deepEqual(measure({ text: 'note' }), NOTE);
  });
  polluted(Object.prototype, 'type', 'heading', () => assert.deepEqual(measure({ text: 'note' }), NOTE));
  polluted(Number.prototype, 'text', 'planted', () => assert.deepEqual(measure(5), BLANK));
});

test('Object.prototype supplies no surface, width, zoom or copy scale', () => {
  /** @type {[string, unknown][]} */ const planted = [['surface', 'tui'], ['width', 8], ['zoom', 3], ['copyScale', 2]];
  for (const [key, value] of planted) {
    polluted(Object.prototype, key, value, () => {
      assert.deepEqual(measure('note'), NOTE, key);
      assert.deepEqual(measure('note', {}), NOTE, key);
      assert.equal(rows('note', 360, 20), 1, key);
      assert.equal(clip('note', { width: 360, height: 20 }).verticalDelta, 0, key);
    });
  }
  polluted(Object.prototype, 'height', 0, () => assert.throws(() => clip('note', { width: 360 }), RangeError));
});

test('a getter on a block, options or rect never runs and supplies nothing', () => {
  let calls = 0;
  const getter = (/** @type {unknown} */ value) => ({ enumerable: true, get() { calls += 1; return value; } });
  assert.deepEqual(measure(Object.defineProperty({}, 'text', getter('getter words'))), BLANK);
  assert.deepEqual(measure('note', Object.defineProperty({}, 'width', getter(8))), NOTE);
  assert.throws(() => clip('note', Object.defineProperty({ width: 360 }, 'height', getter(20))), RangeError);
  assert.deepEqual(measure(Object.defineProperty({}, 'text', { value: 'hidden', enumerable: false })), BLANK);
  assert.equal(calls, 0);
});

test('a hostile proxy block or options read as no data instead of throwing', () => {
  const { proxy, revoke } = Proxy.revocable({ text: 'note' }, {});
  revoke();
  assert.deepEqual(measure(hostile()), BLANK);
  assert.deepEqual(measure(proxy), BLANK);
  assert.deepEqual(measure('note', hostile()), NOTE);
  assert.deepEqual(measure('note', null), NOTE);
  assert.equal(rows('note', 360, 20, hostile()), 1);
  assert.equal(clip(hostile(), { width: 360, height: 20 }, hostile()).lineCount, 0);
  assert.throws(() => clip('note', hostile()), RangeError);
});

test('each field is read once, so a stateful proxy cannot pass a check with one value and size with another', () => {
  /** @type {Record<string, number>} */ const reads = {};
  let got = 0;
  const rect = new Proxy({ width: 360, height: 20 }, {
    get() { got += 1; return got > 2 ? NaN : 20; },
    getOwnPropertyDescriptor(target, key) {
      reads[String(key)] = (reads[String(key)] ?? 0) + 1;
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  const fit = clip({ text: 'note' }, rect);
  assert.equal(fit.verticalDelta, 0);
  assert.equal(fit.horizontalDelta, 0);
  assert.deepEqual(reads, { width: 1, height: 1 });
  assert.equal(got, 0);
});

test('replaced built-ins do not change how copy is split, counted or sized', () => {
  const block = { type: 'paragraph', text: 'alpha   beta\tgamma\r\n漢字 👍🏽' };
  const before = measure(block, { width: 80 });
  /** @type {[object, PropertyKey, unknown][]} */ const swaps = [
    [String.prototype, 'split', () => ['']],
    [Array.prototype, 'find', () => undefined],
    [Array.prototype, Symbol.iterator, function* () {}],
    [RegExp.prototype, 'test', () => false],
    [RegExp.prototype, 'exec', () => null],
    [RegExp.prototype, Symbol.split, () => ['']],
    [Intl.Segmenter.prototype, 'segment', () => []],
    [Object.getPrototypeOf(new Intl.Segmenter().segment('')[Symbol.iterator]()), 'next', () => ({ done: true })],
    [Math, 'max', () => 0],
    [Math, 'ceil', () => 0],
    [Number, 'isFinite', () => false],
  ];
  for (const [proto, key, value] of swaps) {
    /** @type {unknown} */ let after;
    /** @type {unknown} */ let tui;
    polluted(proto, key, value, () => {
      try {
        after = measure(block, { width: 80 });
        tui = measure('note words', { surface: 'tui', width: 4 });
      } catch (error) {
        after = error;
      }
    });
    assert.deepEqual(after, before, String(key));
    assert.deepEqual(tui, { lineCount: 2, requiredHeight: 2, requiredWidth: 5, maxTokenWidth: 5,
      horizontalOverflow: true }, String(key));
  }
});

test('a size that leaves the finite range is refused instead of read as NaN or Infinity', () => {
  assert.throws(() => measure('', { zoom: 1e308 }), RangeError);
  assert.throws(() => measure('note', { zoom: 1e308, copyScale: 1e10 }), RangeError);
  assert.throws(() => rows('note', 360, 5e-324), RangeError);
  assert.throws(() => clip('', { width: 360, height: 20 }, { zoom: 1e308 }), RangeError);
  assert.throws(() => measure('note', { width: '360' }), RangeError);
  assert.throws(() => measure('note', { zoom: '2' }), RangeError);
});

test('a block, options and rect that are one object read each field once', () => {
  /** @type {Record<string, number>} */ const reads = {};
  const one = new Proxy({ text: 'note', width: 360, height: 20 }, {
    getOwnPropertyDescriptor(target, key) {
      reads[String(key)] = (reads[String(key)] ?? 0) + 1;
      if (reads[String(key)] > 1) throw new Error(`second read of ${String(key)}`);
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  const counted = () => {
    for (const key of Object.keys(reads)) delete reads[key];
  };
  /** @type {unknown[]} */ const results = [];
  for (const run of [() => clip('note', one, one), () => clip(one, one, one), () => measure(one, one),
    () => rows(one, 360, 20, one)]) {
    counted();
    try {
      results.push(run());
    } catch (error) {
      results.push(error);
    }
    for (const key of Object.keys(reads)) assert.equal(reads[key], 1, key);
  }
  assert.deepEqual(results[0], { ...NOTE, verticalClipping: false, verticalDelta: 0, horizontalDelta: 0 });
  assert.deepEqual(results[1], results[0]);
  assert.deepEqual(results[2], NOTE);
  assert.equal(results[3], 1);
});

test('a line break at the end of the copy reads no index on String.prototype', () => {
  let calls = 0;
  /** @type {unknown[]} */ const results = [];
  Object.defineProperty(String.prototype, '1',
    { configurable: true, get() { calls += 1; throw new Error('inherited'); } });
  Object.defineProperty(String.prototype, '2', { configurable: true, get() { calls += 1; return '\n'; } });
  try {
    for (const run of [() => measure('\r'), () => measure('a\r'), () => clip({ text: '\r' }, { width: 360, height: 0 }),
      () => rows('a\r', 360, 20)]) {
      try {
        results.push(run());
      } catch (error) {
        results.push(error);
      }
    }
  } finally {
    Reflect.deleteProperty(String.prototype, '1');
    Reflect.deleteProperty(String.prototype, '2');
  }
  assert.equal(Object.hasOwn(String.prototype, '1') || Object.hasOwn(String.prototype, '2'), false);
  assert.equal(calls, 0);
  assert.deepEqual(results[0], { lineCount: 2, requiredHeight: 40, requiredWidth: 0, maxTokenWidth: 0,
    horizontalOverflow: false });
  assert.deepEqual(results[1], { lineCount: 2, requiredHeight: 40, requiredWidth: 8, maxTokenWidth: 8,
    horizontalOverflow: false });
  assert.equal(/** @type {any} */ (results[2]).verticalDelta, 40);
  assert.equal(results[3], 2);
});
