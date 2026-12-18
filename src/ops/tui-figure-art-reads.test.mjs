// A figure's art read from pixels as own data, with every built-in saved when the module loads: a later page script
// that replaces a String, Array, Number, Object or RegExp method, or plants a key on a prototype, changes no art, and
// a hostile getter or proxy never runs or leaks. Every raster here is synthetic. tui-art.js is its own module: these
// tests hold this module's reads and the arrays it fills, not renderTuiArt's.
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { ART_CELL, artSource, figureArt, readArtRow } from './tui-figure-art.js';

const COLS = 40, REFUSED = { name: 'TypeError', message: 'figure pixels cannot be read as data' };
/** 16 by 8 pixels, each colour its own, with the contrast renderTuiArt needs. @returns {any} */
const raster = () => Array.from({ length: 8 }, (_, y) =>
  Array.from({ length: 16 }, (_, x) => [x * 16, y * 30, 255 - x * 16]));
const baseline = figureArt(raster(), COLS);
const ROW = '\x1b[38;2;1;2;3;48;2;4;5;6m▀▄\x1b[39;49m', CELLS = [[[1, 2, 3], [4, 5, 6]], [[4, 5, 6], [1, 2, 3]]];
const trapError = new Error('trap');
const trap = () => { throw trapError; };
const hostile = (/** @type {object} */ target) =>
  new Proxy(target, { get: trap, getOwnPropertyDescriptor: trap, has: trap, ownKeys: trap });
const revoked = () => { const r = Proxy.revocable([], {}); r.revoke(); return r.proxy; };
/** A proxy that claims a length past 2 ** 32 - 1, which its writable length lets it. @param {unknown[]} target */
const LIE = { value: 2 ** 53, writable: true, enumerable: false, configurable: false };
const lying = (target) => new Proxy(target,
  { getOwnPropertyDescriptor: (t, key) => key === 'length' ? LIE : Reflect.getOwnPropertyDescriptor(t, key) });

/** Runs `body` with each descriptor in `keys` defined on `owner`, then puts back what it replaced, Array.prototype's
 * length too. @param {any} owner @param {Record<PropertyKey, PropertyDescriptor>} keys @param {() => void} body */
function planted(owner, keys, body) {
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  const names = Reflect.ownKeys(keys), before = names.map((name) => Object.getOwnPropertyDescriptor(owner, name));
  try {
    for (const name of names) Object.defineProperty(owner, name, { configurable: true, ...keys[name] });
    body();
  } finally {
    for (let i = 0; i < names.length; i += 1) {
      delete owner[names[i]];
      if (before[i]) Object.defineProperty(owner, names[i], /** @type {PropertyDescriptor} */ (before[i]));
    }
    Object.defineProperty(Array.prototype, 'length', /** @type {PropertyDescriptor} */ (length));
  }
  equal(Array.prototype.length, 0);
}
const value = (/** @type {unknown} */ v) => ({ value: v, writable: true });
/** The art `raster()` draws while `keys` are planted on `owner`. @param {any} owner @param {any} keys */
const artWith = (owner, keys) => {
  let art;
  planted(owner, keys, () => { art = figureArt(raster(), COLS); });
  return art;
};

test('a focalBand planted on Object.prototype never crops the figure', () => {
  ok(baseline);
  deepEqual(new Set(baseline.rows), new Set([ART_CELL.repeat(16)]));
  equal(baseline.rows.length, 4);
  deepEqual(artWith(Object.prototype, { focalBand: value([0, 0, 0.5, 1]) }), baseline);
});

test('fg and bg accessors on Object.prototype never run while a row is read', () => {
  let calls = 0, cells;
  const accessor = { get() { calls += 1; return [1, 2, 3]; }, set() { calls += 1; throw trapError; } };
  planted(Object.prototype, { fg: accessor, bg: accessor }, () => { cells = readArtRow(ROW); });
  deepEqual(cells, CELLS);
  deepEqual(artWith(Object.prototype, { fg: accessor, bg: accessor }), baseline);
  equal(calls, 0);
});

test('a replaced Object.create changes no art and no row', () => {
  let cells;
  planted(Object, { create: value(trap) }, () => { cells = readArtRow(ROW); });
  deepEqual(cells, CELLS);
  deepEqual(artWith(Object, { create: value(trap) }), baseline);
});

test('replaced String.prototype methods change no art', () => {
  deepEqual(artWith(String.prototype,
    { split: value(trap), indexOf: value(trap), slice: value(trap), repeat: value(trap) }), baseline);
});

test('a replaced Array.prototype.map changes no art', () => {
  deepEqual(artWith(Array.prototype, { map: value(() => []) }), baseline);
});

test('a replaced global Number never reads a colour code', () => {
  const SavedNumber = Number;
  const number = new Proxy(SavedNumber, {
    apply(target, self, args) {
      if (typeof args[0] === 'string') throw trapError;
      return Reflect.apply(target, self, args);
    },
  });
  deepEqual(artWith(globalThis, { Number: value(number) }), baseline);
  equal(globalThis.Number, SavedNumber);
});

test('replaced RegExp.prototype test and exec never refuse an art source', () => {
  /** @type {string[]} */ let got = [];
  planted(RegExp.prototype, { test: value(() => false), exec: value(() => null) }, () => {
    got = [artSource('/harbour.png'), artSource('data:image/png;base64,AAAA'),
      artSource('https://elsewhere.test/a.png')];
  });
  deepEqual(got, ['/harbour.png', 'data:image/png;base64,AAAA', '']);
});

test('an index setter on Array.prototype never runs while a row fills its cells and codes', () => {
  let calls = 0, cells;
  planted(Array.prototype, { 0: { get: () => undefined, set() { calls += 1; throw trapError; } } },
    () => { cells = readArtRow(ROW); });
  deepEqual(cells, CELLS);
  equal(calls, 0);
});

test('an empty raster, or a row of no pixels, draws no art and reads no Array.prototype index', () => {
  let calls = 0, empty, emptyRow;
  planted(Array.prototype, { 0: { get() { calls += 1; return [[0, 0, 0]]; } } }, () => {
    empty = figureArt([], COLS);
    emptyRow = figureArt([[]], COLS);
  });
  equal(empty, null);
  equal(emptyRow, null);
  equal(calls, 0);
});

test('a hole is no row and no pixel, never filled from Array.prototype', () => {
  const row = raster()[1], holeRow = raster(), holePixel = raster();
  delete holeRow[1];
  delete holePixel[2][1];
  /** @type {unknown[]} */ const got = [];
  planted(Array.prototype, { 1: value(row) }, () => { got[0] = figureArt(holeRow, COLS); });
  planted(Array.prototype, { 1: value(row[1]) }, () => { got[1] = figureArt(holePixel, COLS); });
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

test('a proxy that claims a length past an array\'s draws no art', () => {
  const lyingRow = raster();
  lyingRow[4] = lying(lyingRow[4]);
  equal(figureArt(/** @type {any} */ (lying(raster())), COLS), null);
  equal(figureArt(lyingRow, COLS), null);
});

test('a proxy whose trap throws is refused with the module\'s own TypeError, never the trap\'s', () => {
  const nested = raster(), pixel = raster();
  nested[2] = hostile(nested[2]);
  pixel[0][5] = hostile([1, 2, 3]);
  for (const pixels of [hostile(raster()), nested, pixel, revoked()]) {
    throws(() => figureArt(/** @type {any} */ (pixels), COLS), (error) => {
      ok(error !== trapError);
      throws(() => { throw error; }, REFUSED);
      return true;
    });
  }
});

test('a colour code with no end, or a cell with no colours, is refused rather than read on', () => {
  throws(() => readArtRow('\x1b[38;2;1;2;3▀'), { name: 'TypeError', message: 'a colour code has no end' });
  throws(() => readArtRow('▀'), { name: 'TypeError', message: 'a half-block cell needs both colours' });
  throws(() => readArtRow(/** @type {any} */ (hostile([]))), { name: 'TypeError', message: 'an art row is a string' });
});
