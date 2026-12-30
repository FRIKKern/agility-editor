// A figure's art read from pixels as own data, with every built-in saved when the module loads: a later page script
// that replaces a String, Array, Number, Object or RegExp method, or plants a key on a prototype, changes no art, and
// a hostile getter or proxy never runs or leaks. Every raster here is synthetic. tui-art.js is its own module: these
// tests hold this module's reads and the arrays it fills, not renderTuiArt's.
import { ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { figureArt, readArtRow } from './tui-figure-art.js';

const COLS = 40, REFUSED = { name: 'TypeError', message: 'figure pixels cannot be read as data' };
/** 16 by 8 pixels, each colour its own, with the contrast renderTuiArt needs. @returns {any} */
const raster = () => Array.from({ length: 8 }, (_, y) =>
  Array.from({ length: 16 }, (_, x) => [x * 16, y * 30, 255 - x * 16]));
const trapError = new Error('trap');
const trap = () => { throw trapError; };
const hostile = (/** @type {object} */ target) =>
  new Proxy(target, { get: trap, getOwnPropertyDescriptor: trap, has: trap, ownKeys: trap });
const revoked = () => { const r = Proxy.revocable([], {}); r.revoke(); return r.proxy; };
const value = (/** @type {unknown} */ v) => ({ value: v, writable: true });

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
