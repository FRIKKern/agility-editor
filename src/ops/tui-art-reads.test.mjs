import assert from 'node:assert/strict';
import test from 'node:test';
import { renderTuiArt } from './tui-art.js';

/** @typedef {import('./tui-art.js').Pixel} Pixel */

const LOW = /** @type {Pixel} */ ([11, 22, 33]);
const HIGH = /** @type {Pixel} */ ([234, 223, 212]);
const fallback = Object.freeze({ alt: 'Ridgeline at dawn' });
const csi = String.fromCharCode(27) + '[';

/** @param {number} cols @param {number} rows @param {(x: number, y: number) => Pixel} pixel */
function raster(cols, rows, pixel) {
  return Array.from({ length: rows }, (_, y) => Array.from({ length: cols }, (_, x) => pixel(x, y)));
}
const checker = () => raster(4, 4, (x, y) => (x + y) % 2 ? HIGH : LOW);
const line = csi + '38;2;11;22;33;48;2;234;223;212m▀▄▀▄' + csi + '39;49m';
const ART = { kind: 'art', mode: 'truecolor', cols: 4, rows: 2, lines: [line, line], fallback };
/** @param {string} reason */
const card = (reason) => ({ kind: 'card', reason, fallback });

/** Runs `body` with each [owner, key, descriptor] planted, then puts every one back as it was.
 * @param {[object, PropertyKey, PropertyDescriptor][]} plants @param {() => void} body */
function planted(plants, body) {
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  // Indexes only: a planted iterator or array method must not stop the planting or the restoring.
  const count = plants.length;
  const saved = Array.from(plants, (plant) => Object.getOwnPropertyDescriptor(plant[0], plant[1]));
  try {
    for (let at = 0; at < count; at++) {
      Reflect.defineProperty(plants[at][0], plants[at][1], /** @type {PropertyDescriptor} */ ({ __proto__: null,
        configurable: true, ...plants[at][2] }));
    }
    body();
  } finally {
    for (let at = count - 1; at >= 0; at--) {
      Reflect.deleteProperty(plants[at][0], plants[at][1]);
      const entry = /** @type {PropertyDescriptor | undefined} */ (saved[at]);
      if (entry) Reflect.defineProperty(plants[at][0], plants[at][1], entry);
    }
    if (length) Reflect.defineProperty(Array.prototype, 'length', length);
  }
}
/** @param {unknown} value */
const data = (value) => /** @type {PropertyDescriptor} */ ({ value, writable: true });

test('reads each object\'s own keys once per call, even when rows and pixels are shared', () => {
  /** @type {Map<string, number>} */ const reads = new Map();
  /** @type {string[]} */ const gets = [];
  /** @param {string} name @param {object} target @returns {any} */
  const counted = (name, target) => new Proxy(target, {
    getOwnPropertyDescriptor(object, key) {
      const at = `${name}.${String(key)}`;
      reads.set(at, (reads.get(at) ?? 0) + 1);
      return Reflect.getOwnPropertyDescriptor(object, key);
    },
    get(object, key) {
      gets.push(`${name}.${String(key)}`);
      return Reflect.get(object, key);
    },
  });
  const low = counted('low', [...LOW]), high = counted('high', [...HIGH]);
  const even = counted('even', [low, high, low, high]), odd = counted('odd', [high, low, high, low]);
  const pixels = counted('pixels', [even, odd, even, odd]);
  const input = counted('input', { pixels, fallback });
  const budget = counted('budget', { cols: 4, rows: 2 });
  assert.deepEqual(renderTuiArt(input, budget), ART);
  assert.deepEqual(gets, []);
  for (const [key, count] of reads) assert.equal(count, 1, key);
  assert.equal(reads.get('low.0'), 1);
  assert.equal(reads.get('pixels.length'), 1);
  assert.deepEqual(renderTuiArt(input, budget), ART);
  assert.equal(reads.get('low.0'), 2, 'a second call reads again');
});

test('a throwing or revoked proxy anywhere reads as no value and never throws', () => {
  const thrown = { reason: 'a forged throw' };
  const revoked = () => {
    const { proxy, revoke } = Proxy.revocable([], {});
    revoke();
    return proxy;
  };
  const hostile = new Proxy([0, 0, 1, 1], { getOwnPropertyDescriptor() { throw thrown; } });
  const forged = new Proxy([...LOW], {
    getOwnPropertyDescriptor() { return { get value() { throw thrown; }, enumerable: true, configurable: true }; },
  });
  const rows = checker(), budget = { cols: 4, rows: 2 };
  /** @type {[unknown, unknown, object][]} */ const cases = [
    [revoked(), budget, { kind: 'card', reason: 'raster', fallback: undefined }],
    [{ pixels: rows, fallback }, revoked(), card('dimensions')],
    [{ pixels: revoked(), fallback }, budget, card('raster')],
    [{ pixels: [rows[0], revoked(), rows[2], rows[3]], fallback }, budget, card('raster')],
    [{ pixels: [rows[0], [LOW, hostile, LOW, HIGH], rows[2], rows[3]], fallback }, budget, card('raster')],
    [{ pixels: [rows[0], [LOW, forged, LOW, HIGH], rows[2], rows[3]], fallback }, budget, card('raster')],
    [{ pixels: rows, focalBand: hostile, fallback }, budget, card('focal-band')],
    [{ pixels: rows, focalBand: revoked(), fallback }, budget, card('focal-band')],
  ];
  for (const [input, size, expected] of cases) {
    assert.deepEqual(renderTuiArt(/** @type {any} */ (input), /** @type {any} */ (size)), expected);
  }
});

test('a getter, an inherited key or a hidden key is no value, and no getter runs', () => {
  const ran = () => assert.fail('a getter ran');
  const input = Object.defineProperty({ fallback }, 'pixels', { get: ran, enumerable: true });
  assert.deepEqual(renderTuiArt(input, { cols: 4, rows: 2 }), card('raster'));
  const inherited = Object.create({ cols: 4, rows: 2 });
  assert.deepEqual(renderTuiArt({ pixels: checker(), fallback }, inherited), card('dimensions'));
  const hidden = Object.defineProperty({ cols: 4, rows: 2 }, 'mode', { value: 'mono', enumerable: false });
  assert.deepEqual(renderTuiArt({ pixels: checker(), fallback }, hidden), ART);
  const rows = checker();
  /** @type {unknown} */ let holed;
  planted([[Array.prototype, '1', data(rows[1])]], () => {
    holed = renderTuiArt({ pixels: [rows[0], , rows[2], rows[3]], fallback }, { cols: 4, rows: 2 });
  });
  assert.deepEqual(holed, card('raster'));
});

test('built-ins replaced after load change no line', () => {
  const input = { pixels: checker(), fallback }, budget = { cols: 4, rows: 2 };
  const braille = renderTuiArt(input, { cols: 4, rows: 2, mode: 'braille' });
  const noop = () => undefined;
  /** @type {[object, PropertyKey, PropertyDescriptor][]} */ const plants = [
    [Array, 'from', data(() => [])], [Array, 'isArray', data(() => false)],
    [Array.prototype, 'join', data(() => 'x')], [Array.prototype, 'map', data(() => [])],
    [Array.prototype, 'push', data(() => 0)], [Array.prototype, Symbol.iterator, data(function* none() {})],
    [Math, 'round', data(() => 0)], [Math, 'min', data(() => 0)], [Math, 'max', data(() => 0)],
    [Math, 'floor', data(() => 0)], [String, 'fromCharCode', data(() => '?')],
    [Number, 'isSafeInteger', data(() => false)], [Number, 'isInteger', data(() => false)],
    [Number, 'isFinite', data(() => false)], [Object, 'getOwnPropertyDescriptor', data(noop)],
    [Object, 'hasOwn', data(() => false)], [Object, 'defineProperty', data(noop)],
    [Map.prototype, 'get', data(noop)], [Map.prototype, 'set', data(noop)], [Map.prototype, 'has', data(() => true)],
    [Reflect, 'apply', data(noop)],
  ];
  /** @type {unknown} */ let plain, dots;
  planted(plants, () => {
    plain = renderTuiArt(input, budget);
    dots = renderTuiArt(input, { cols: 4, rows: 2, mode: 'braille' });
  });
  assert.deepEqual(plain, ART);
  assert.deepEqual(dots, braille);
});

test('an index setter, Object.prototype get and set, or a planted iterator cannot take a line', () => {
  const taken = { count: 0 };
  const input = { pixels: checker(), fallback }, budget = { cols: 4, rows: 2 };
  /** @type {any} */ let result;
  planted([
    [Array.prototype, '0', { get: () => 'planted', set: () => { taken.count++; } }],
    [Object.prototype, 'get', data(() => 'planted')], [Object.prototype, 'set', data(() => {})],
    [Object.prototype, Symbol.iterator, data(function* none() {})],
  ], () => {
    result = renderTuiArt(input, budget);
  });
  assert.equal(Object.hasOwn(Array.prototype, '0'), false);
  assert.equal(Array.prototype.length, 0);
  assert.equal(taken.count, 0);
  assert.ok(Object.hasOwn(Reflect.getOwnPropertyDescriptor(result.lines, '0') ?? {}, 'value'));
  assert.deepEqual(result, ART);
});

test('a list past 65535 entries or a raster past the read budget is refused before any sampling', () => {
  const wide = new Array(65536).fill(LOW);
  assert.deepEqual(renderTuiArt({ pixels: [wide, wide], fallback }, { cols: 8, rows: 4 }), card('raster'));
  const tall = new Array(65536).fill([LOW, HIGH, LOW, HIGH]);
  assert.deepEqual(renderTuiArt({ pixels: tall, fallback }, { cols: 8, rows: 4 }), card('raster'));
  let reads = 0;
  const stripe = Array.from({ length: 1024 }, (_, x) => x % 2 ? HIGH : LOW);
  const row = new Proxy(stripe, {
    getOwnPropertyDescriptor(target, key) {
      reads++;
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  const shared = new Array(1024).fill(row);
  assert.deepEqual(renderTuiArt({ pixels: shared, fallback }, { cols: 8, rows: 4 }), card('raster'));
  assert.ok(reads <= 1025, `${reads} reads of one shared row`);
  const real = raster(256, 256, (x) => x < 128 ? LOW : HIGH);
  const art = renderTuiArt({ pixels: real, fallback }, { cols: 80, rows: 24 });
  assert.equal(art.kind, 'art');
  assert.equal(art.kind === 'art' && art.lines.length, 24);
});

test('the read budget stops before the read that would pass it, so no trap runs past the last step', () => {
  // 1023 rows of 1 + 1024 × 4 steps, then row 1023's own step and 768 pixels: 4,194,304 steps, the whole budget.
  const stripe = Array.from({ length: 1024 }, (_, x) => x % 2 ? HIGH : LOW);
  /** @type {Set<PropertyKey>} */ const touched = new Set();
  const last = new Proxy(stripe, {
    getOwnPropertyDescriptor(target, key) {
      touched.add(key);
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  const pixels = Array.from({ length: 1025 }, (_, y) => y === 1023 ? last : stripe);
  assert.deepEqual(renderTuiArt({ pixels, fallback }, { cols: 8, rows: 4 }), card('raster'));
  assert.ok(touched.has('767'));
  assert.equal(touched.has('768'), false);
});

test('a 4:1 raster of 240 rows by 1440 own pixels, as the Terminal figure reader hands it, still draws', () => {
  // 240 rows of 1 + 1440 × 4 steps is 1,382,640, inside the budget: a narrower budget refused it.
  const wide = raster(1440, 240, (x) => /** @type {Pixel} */ (x % 360 < 180 ? [...LOW] : [...HIGH]));
  const art = renderTuiArt({ pixels: wide, fallback }, { cols: 52, rows: 8 });
  assert.equal(art.kind, 'art');
  assert.equal(art.kind === 'art' && art.cols, 52);
});
