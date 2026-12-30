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
