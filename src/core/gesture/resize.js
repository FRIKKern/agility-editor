// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/editor.js
// updateResize and endGesture's drop for one block, adapted: pure functions on a section, a frame and a snapshot, a
// pointer y read from the grid's top, a floor in columns passed in, and one `place` op on the drop. The rows a block's
// content needs, the margin-track east rule, groups and the grid's bottom edge stay with the caller.
// The section, options, pointer, state and snapshot are read as own enumerable data only: a getter, a hidden or
// inherited key, a hole or Array.prototype gives nothing, each (object, key) is read once per call, and a proxy trap
// that throws or a revoked proxy holds nothing and throws nothing. The snap, shape and mirror rules get a copy of the
// snapshot's own data. No member a page could replace on a prototype or a global is leaned on: each is taken once, at
// load, and no list is destructured through its iterator.

import { snapColumn, snapRow } from '../../geometry/snap.js';
import { keepsShape, ratioOf, shapeRows } from './resize-ratio.js';
import { mirrorsPull, mirrorSpan, mirrorArea } from './resize-mirror.js';
import { boxOf, dropOp } from './drop.js';

const SavedMap = Map, SavedError = Error, { get: mapGet, set: mapSet, has: mapHas } = Map.prototype;
const LIST = Symbol('list');
const apply = Reflect.apply, ownKeys = Reflect.ownKeys;
const { getOwnPropertyDescriptor: describe, defineProperty, hasOwn } = Object;
const isArray = Array.isArray, isSafeInteger = Number.isSafeInteger, { max, min } = Math;
const includes = String.prototype.includes;

/** @typedef {import('../../geometry/snapshot.js').Snapshot} Snapshot */
/** @typedef {import('./drop.js').Area} Area */
/** @typedef {import('./drop.js').Box} Box */
/** @typedef {{ x: number, y: number, shift?: boolean, alt?: boolean }} Pointer y from the grid's top */
/**
 * @typedef {{ sid: string, frame: string, id: string, dir: string, m: Snapshot, orig: Area, target: Area, ghost: Box,
 *   x0: number, y0: number, leastCols: number, ratio0: number, derived?: object }} ResizeState
 */
/** @typedef {{ value: unknown, enumerable: boolean } | null} Entry */
/** @typedef {Map<unknown, Map<PropertyKey, Entry>>} Reads */

/** An own data property, described once per call (0 and "0" one key); else null. @param {Reads} reads
 * @param {unknown} value @param {PropertyKey} key @returns {Entry} */
function entryOf(reads, value, key) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return null;
  const k = typeof key === 'number' ? '' + key : key;
  let seen = apply(mapGet, reads, [value]);
  if (seen === undefined) apply(mapSet, reads, [value, seen = new SavedMap()]);
  if (apply(mapHas, seen, [k])) return apply(mapGet, seen, [k]);
  /** @type {Entry} */ let found = null;
  try {
    const entry = describe(value, k);
    if (entry !== undefined && hasOwn(entry, 'value')) {
      found = /** @type {Entry} */ ({ __proto__: null, value: entry.value, enumerable: entry.enumerable === true });
    }
  } catch {
    found = null;
  }
  apply(mapSet, seen, [k, found]);
  return found;
}

/** An own enumerable data value. @param {Reads} reads @param {unknown} value @param {PropertyKey} key
 * @returns {any} */
function own(reads, value, key) {
  const entry = entryOf(reads, value, key);
  return entry !== null && entry.enumerable ? entry.value : undefined;
}

/** An own number, or NaN. @param {Reads} reads @param {unknown} value @param {string} key */
function num(reads, value, key) {
  const v = own(reads, value, key);
  return typeof v === 'number' ? v : NaN;
}

/** Sets key past any setter. @param {object} on @param {PropertyKey} key @param {unknown} value */
function put(on, key, value) {
  defineProperty(on, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, enumerable: true,
    writable: true, configurable: true }));
}

/** A copy of an array of own enumerable data items, no holes, or null; made once per call, so a list shared by two
 * inputs is described once. @param {Reads} reads @param {unknown} list @returns {unknown[] | null} */
function listOf(reads, list) {
  try {
    if (!isArray(list)) return null;
  } catch {
    return null;
  }
  let seen = apply(mapGet, reads, [list]);
  if (seen === undefined) apply(mapSet, reads, [list, seen = new SavedMap()]);
  if (!apply(mapHas, seen, [LIST])) apply(mapSet, seen, [LIST, copyList(reads, list)]);
  return apply(mapGet, seen, [LIST]);
}

/** @param {Reads} reads @param {unknown} list @returns {unknown[] | null} */
function copyList(reads, list) {
  try {
    const length = entryOf(reads, list, 'length')?.value;
    if (typeof length !== 'number' || !isSafeInteger(length) || length < 0) return null;
    const keys = ownKeys(/** @type {object} */ (list));
    let count = 0;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i], n = typeof key === 'string' ? +key : -1;
      if (isSafeInteger(n) && n >= 0 && n < length && '' + n === key) count++;
    }
    if (count !== length) return null;
    /** @type {unknown[]} */ const out = [];
    for (let i = 0; i < length; i++) {
      const entry = entryOf(reads, list, i);
      if (entry === null || !entry.enumerable) return null;
      put(out, i, entry.value);
    }
    return out;
  } catch {
    return null;
  }
}

/** Item i of a copy if a number, else NaN. @param {unknown[]} list @param {number} i */
function at(list, i) {
  const v = isSafeInteger(i) && i >= 0 && i < list.length ? list[i] : undefined;
  return typeof v === 'number' ? v : NaN;
}

/** A copy of the snapshot for the rules. @param {Reads} reads @param {unknown} m @returns {any} */
function gridOf(reads, m) {
  const starts = own(reads, m, 'colStart'), ends = own(reads, m, 'colEnd');
  const colStart = listOf(reads, starts) ?? [];
  const colEnd = ends === starts ? colStart : listOf(reads, ends) ?? [];
  return { __proto__: null, colStart, colEnd, cg: num(reads, m, 'cg'), rg: num(reads, m, 'rg'),
    pitch: num(reads, m, 'pitch') };
}

/** @param {unknown} v @returns {PropertyKey[]} */
function keysOf(v) {
  try {
    return ownKeys(/** @type {object} */ (v));
  } catch {
    return [];
  }
}

const say = (/** @type {unknown} */ v) => (typeof v === 'string' ? v : 'that');

/** drop.js areaOf on this call's reads, with frameAt's implied compact frame, so a list the place and the snapshot
 * share is read once. @param {Reads} reads @param {unknown} section @param {unknown} frame @param {unknown} id
 * @param {unknown} derived @returns {Area} */
function areaOf(reads, section, frame, id, derived) {
  const frames = own(reads, own(reads, section, 'layout'), 'frames');
  let f = typeof frame === 'string' ? own(reads, frames, frame) : undefined;
  if (f === undefined && frame === 'compact' && !entryOf(reads, frames, 'compact')?.enumerable
    && own(reads, own(reads, frames, 'wide'), 'ref') === true) f = { __proto__: null };
  if (!f) throw new SavedError(`${say(frame)} is not a frame of this section`);
  const places = own(reads, f, 'places');
  const place = typeof id === 'string' ? own(reads, places ?? derived, id) : undefined;
  const area = place ? listOf(reads, own(reads, place, 'area')) : null;
  const hint = places ? '' : ': pass its derived boxes';
  if (area === null) throw new SavedError(`${say(id)} has no place in ${say(frame)}${hint}`);
  return /** @type {Area} */ (area);
}

const clamp = (/** @type {number} */ v, /** @type {number} */ lo, /** @type {number} */ hi) => max(lo, min(v, hi));

/**
 * The press on a handle: `dir` is n, s, e, w or a corner (ne, nw, se, sw). The step counts from the press, wherever
 * on the handle that was. `leastCols` is the block's floor in columns (1 when it is no number).
 * @param {any} section @param {string} frame @param {string} id @param {string} dir @param {Pointer} pointer
 * @param {Snapshot} snapshot @param {{ derived?: Record<string, { area: number[] }>, leastCols?: number }} [opts]
 * @returns {ResizeState}
 */
export function startResize(section, frame, id, dir, pointer, snapshot, opts) {
  /** @type {Reads} */ const reads = new SavedMap();
  const derived = own(reads, opts, 'derived'), floor = own(reads, opts, 'leastCols');
  const leastCols = typeof floor === 'number' ? floor : 1;
  const orig = areaOf(reads, section, frame, id, derived);
  const ghost = boxOf(gridOf(reads, snapshot), orig);
  return { sid: /** @type {string} */ (own(reads, section, 'id')), frame, id, dir, m: snapshot, orig, target: orig,
    ghost, x0: num(reads, pointer, 'x'), y0: num(reads, pointer, 'y'), leastCols, ratio0: ratioOf(ghost),
    ...(derived && { derived }) };
}

/**
 * A pointer move: the ghost's pulled edge follows the pointer, stopping at the block's floor and the grid's sides,
 * and the target snaps (FE:G4, FE:R3). Shift on a corner keeps the shape; Alt mirrors the pull about the centre.
 * The edges not pulled stay where they were. Returns the next state; the input is not changed.
 * @param {ResizeState} state @param {Pointer} pointer @returns {ResizeState}
 */
export function updateResize(state, pointer) {
  /** @type {Reads} */ const reads = new SavedMap();
  /** @type {any} */ const next = {}, keys = keysOf(state);
  for (let i = 0; i < keys.length; i++) {
    const entry = entryOf(reads, state, keys[i]);
    if (entry !== null && entry.enumerable) put(next, keys[i], entry.value);
  }
  const m = gridOf(reads, own(reads, state, 'm')), orig = listOf(reads, own(reads, state, 'orig')) ?? [];
  const way = own(reads, state, 'dir'), dir = typeof way === 'string' ? way : '';
  const has = (/** @type {string} */ s) => apply(includes, dir, [s]);
  const leastCols = num(reads, state, 'leastCols'), ratio0 = num(reads, state, 'ratio0');
  let r0 = at(orig, 0), c0 = at(orig, 1), r1 = at(orig, 2), c1 = at(orig, 3), s = null;
  const dx = num(reads, pointer, 'x') - num(reads, state, 'x0');
  const dy = num(reads, pointer, 'y') - num(reads, state, 'y0');
  const last = m.colStart.length + 1;
  const gl = at(m.colStart, 0), gr = at(m.colEnd, m.colEnd.length - 1);
  const home = boxOf(m, /** @type {Area} */ (orig));
  const left0 = home.x, right0 = home.x + home.width;
  let L = left0, R = right0;
  // The floor in pixels, so the ghost is never narrower than the columns it can end at.
  const leastPx = at(m.colEnd, leastCols) - at(m.colStart, 1);
  if (has('e')) R = clamp(R + dx, L + leastPx, gr);
  if (has('w')) L = clamp(L + dx, gl, R - leastPx);
  const mirror = mirrorsPull({ altKey: own(reads, pointer, 'alt') }, false);
  if (mirror && (has('e') || has('w'))) {
    s = mirrorSpan(left0, right0, has('e') ? R - right0 : left0 - L, leastPx, gl, gr, false);
    L = s[0], R = s[1];
  }
  if (has('e')) c1 = snapColumn(m, c1, dx, min(c0 + leastCols, last), last);
  if (has('w')) c0 = snapColumn(m, c0, dx, 1, max(1, c1 - leastCols));
  if (has('s')) r1 = max(r0 + 1, snapRow(m, r1, dy));
  if (has('n')) r0 = min(r1 - 1, max(1, snapRow(m, r0, dy)));
  const shape = keepsShape({ shiftKey: own(reads, pointer, 'shift') }, dir) && ratio0;
  if (shape) s = shapeRows(m, ratio0, [r0, c0, r1, c1], dir), r0 = s[0], c0 = s[1], r1 = s[2], c1 = s[3];
  if (mirror) {
    s = mirrorArea(dir, /** @type {Area} */ (orig), [r0, c0, r1, c1], leastCols, last);
    r0 = s[0], c0 = s[1], r1 = s[2], c1 = s[3];
  }
  // The ghost's height: one row at the least; with Shift the corner follows the block's diagonal.
  const least = m.pitch - m.rg, bottom0 = home.y + home.height;
  let T = home.y, B = bottom0;
  const keptH = shape ? (R - L) / ratio0 : 0;
  if (has('s')) B = max(T + least, shape ? T + keptH : B + dy);
  if (has('n')) T = clamp(shape ? B - keptH : T + dy, 0, B - least);
  if (mirror && (has('n') || has('s'))) {
    s = mirrorSpan(home.y, bottom0, has('s') ? B - bottom0 : home.y - T, least, 0, Infinity, false);
    T = s[0], B = s[1];
  }
  put(next, 'target', [r0, c0, r1, c1]);
  put(next, 'ghost', { x: L, y: T, width: R - L, height: B - T });
  return next;
}

/**
 * The drop: one `place` op to the target, or null when it is the area at the press.
 * @param {ResizeState} state
 */
export const endResize = (state) => dropOp(state);
