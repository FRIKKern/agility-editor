// A figure's art read from pixels as own data, with every built-in saved when the module loads: a later page script
// that replaces a String, Array, Number or RegExp method, or plants a key on a prototype, changes no art, and a
// hostile getter or proxy never runs or leaks. Every raster here is synthetic.
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { ART_CELL, artSource, figureArt } from './tui-figure-art.js';

const COLS = 40;
/** 16 by 8 pixels, each colour its own, with the contrast renderTuiArt needs. @returns {any} */
const raster = () => Array.from({ length: 8 }, (_, y) =>
  Array.from({ length: 16 }, (_, x) => [x * 16, y * 30, 255 - x * 16]));
const baseline = figureArt(raster(), COLS);
const trapError = new Error('trap');
const trap = () => { throw trapError; };
const hostile = (/** @type {object} */ target) =>
  new Proxy(target, { get: trap, getOwnPropertyDescriptor: trap, has: trap, ownKeys: trap });
const revoked = () => { const r = Proxy.revocable([], {}); r.revoke(); return r.proxy; };

/** Runs `body` with each descriptor in `keys` defined on `owner`, then puts back what it replaced.
 * @param {any} owner @param {Record<PropertyKey, PropertyDescriptor>} keys @param {() => void} body */
function planted(owner, keys, body) {
  const names = Reflect.ownKeys(keys), before = names.map((name) => Object.getOwnPropertyDescriptor(owner, name));
  try {
    for (const name of names) Object.defineProperty(owner, name, { configurable: true, ...keys[name] });
    body();
  } finally {
    for (let i = 0; i < names.length; i += 1) {
      delete owner[names[i]];
      if (before[i]) Object.defineProperty(owner, names[i], /** @type {PropertyDescriptor} */ (before[i]));
    }
  }
}
const value = (/** @type {unknown} */ v) => ({ value: v, writable: true });

test('a focalBand planted on Object.prototype never crops the figure', () => {
  ok(baseline);
  equal(baseline.rows.length, 4);
  deepEqual(new Set(baseline.rows), new Set([ART_CELL.repeat(16)]));
  let art;
  planted(Object.prototype, { focalBand: value([0, 0, 0.5, 1]) }, () => { art = figureArt(raster(), COLS); });
  deepEqual(art, baseline);
});

test('fg and bg accessors on Object.prototype never run while a row is read', () => {
  let art, calls = 0;
  const accessor = { get() { calls += 1; return [1, 2, 3]; }, set() { calls += 1; throw trapError; } };
  planted(Object.prototype, { fg: accessor, bg: accessor }, () => { art = figureArt(raster(), COLS); });
  deepEqual(art, baseline);
  equal(calls, 0);
});

test('replaced String.prototype methods change no art', () => {
  let art;
  planted(String.prototype, { split: value(trap), indexOf: value(trap), slice: value(trap), repeat: value(trap) },
    () => { art = figureArt(raster(), COLS); });
  deepEqual(art, baseline);
});

test('a replaced Array.prototype.map changes no art', () => {
  let art;
  planted(Array.prototype, { map: value(() => []) }, () => { art = figureArt(raster(), COLS); });
  deepEqual(art, baseline);
});

test('a replaced global Number never reads a colour code', () => {
  let art;
  const SavedNumber = Number;
  const number = new Proxy(SavedNumber, {
    apply(target, self, args) {
      if (typeof args[0] === 'string') throw trapError;
      return Reflect.apply(target, self, args);
    },
  });
  planted(globalThis, { Number: value(number) }, () => { art = figureArt(raster(), COLS); });
  equal(globalThis.Number, SavedNumber);
  deepEqual(art, baseline);
});

test('replaced RegExp.prototype test and exec never refuse an art source', () => {
  /** @type {string[]} */ let got = [];
  planted(RegExp.prototype, { test: value(() => false), exec: value(() => null) }, () => {
    got = [artSource('/harbour.png'), artSource('data:image/png;base64,AAAA'),
      artSource('https://elsewhere.test/a.png')];
  });
  deepEqual(got, ['/harbour.png', 'data:image/png;base64,AAAA', '']);
});

test('an index setter on Array.prototype never runs for a cell', () => {
  let art, calls = 0;
  planted(Array.prototype, { 0: {
    get() { return undefined; },
    set(v) {
      if (Array.isArray(v) && v.length === 2) { calls += 1; throw trapError; }
      Object.defineProperty(this, 0, { value: v, writable: true, enumerable: true, configurable: true });
    },
  } }, () => { art = figureArt(raster(), COLS); });
  deepEqual(art, baseline);
  equal(calls, 0);
});

test('a hole is no row and no pixel, never filled from Array.prototype', () => {
  const rows = raster(), row = rows[1], pixel = row[1];
  const holeRow = raster();
  delete holeRow[1];
  const holePixel = raster();
  delete holePixel[2][1];
  /** @type {unknown[]} */ let got = [];
  planted(Array.prototype, { 1: value(row) }, () => { got[0] = figureArt(holeRow, COLS); });
  planted(Array.prototype, { 1: value(pixel) }, () => { got[1] = figureArt(holePixel, COLS); });
  deepEqual(got, [null, null]);
});

test('a getter on a row or a pixel never runs, and draws no art', () => {
  let calls = 0;
  const rows = raster(), row = rows[0];
  Object.defineProperty(rows, 0, { get() { calls += 1; return row; }, enumerable: true, configurable: true });
  const pixels = raster(), colour = pixels[3][3];
  Object.defineProperty(pixels[3], 3, { get() { calls += 1; return colour; }, enumerable: true, configurable: true });
  equal(figureArt(rows, COLS), null);
  equal(figureArt(pixels, COLS), null);
  equal(calls, 0);
});

test('a proxy whose trap throws is refused with a TypeError of the module, never the trap\'s', () => {
  const nested = raster();
  nested[2] = hostile(nested[2]);
  const pixel = raster();
  pixel[0][5] = hostile([1, 2, 3]);
  for (const pixels of [hostile(raster()), nested, pixel, revoked()]) {
    throws(() => figureArt(/** @type {any} */ (pixels), COLS), (error) => error !== trapError
      && error instanceof TypeError && /figure pixels cannot be read/.test(String(error.message)));
  }
});
